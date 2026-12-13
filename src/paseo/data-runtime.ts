import type { AgentUsage as ProtocolUsage } from '@getpaseo/protocol/agent-types';
import type {
  PaseoAgent,
  PaseoAgentQueueItem,
  PaseoAgentTimelineEvent,
  PaseoApi,
  PaseoWorkspace,
} from '@getpaseo/client';

import { TetherCache, reconcileCursor, searchItemsSnippet, type CachedCursor } from './cache';
import { findCachedImageUri, persistLocalImageUri, saveCachedImageBytes } from './image-cache';
import { mergeTimelinePage, timelinePageCursor, type TimelinePage } from './timeline-sync';
import {
  finishCompactionItem,
  isCompactionItem,
  isVisibleAgent,
  mapAgentConversation,
  mapHost,
  mapPermissionItem,
  mapProfiles,
  mapProviders,
  mapTimelineItem,
  mapWorkspace,
  mergeTimelineItems,
  retireTimelineItems,
} from './mappers';
import type { ConnectionPoolSnapshot, HostConnectionSnapshot, PaseoConnectionPool } from './connection-pool';
import {
  cancelAgent,
  createMobileApi,
  readFile,
  updateAgentConfiguration,
  updateAgentName,
  type MobileDaemonClient,
} from './sdk';
import { uploadAttachment } from './attachment-upload';
import { openTetherCache } from './sqlite-cache';
import { connectionPool } from './runtime';
import { FILE_PREVIEW_MAX_BYTES, type FileKind } from '../files/format';
import type { SlashCommand } from '../chat/slash';
import { isLanguageSetting, type LanguageSetting } from '../i18n/resolve';
import { useApp } from '../store/app';
import type { AgentConfig, AgentUsage, Attachment, Conversation, PermissionDecision, Provider, ProviderQuota, QueuedMessage, SendBehavior, QuotaDisplay, SendErrorCode, TimelineItem, UserItem } from '@/types';

const TIMELINE_PERSIST_DELAY_MS = 250;
const MAX_TIMELINE_SUBSCRIPTIONS = 3;
const TIMELINE_TAIL_LIMIT = 80;
const TIMELINE_CATCH_UP_LIMIT = 200;
const TIMELINE_CATCH_UP_PAGES = 5;
/** Batch live chunks per frame (~16 ms). Tests lack requestAnimationFrame, so use setTimeout. */
const LIVE_FLUSH_DELAY_MS = 16;
/** Startup delay before warming recent sessions. */
const WARMUP_DELAY_MS = 800;
/** Warm only the most recent conversations. */
const WARMUP_CONVERSATIONS = 3;
/** Minimum interval between foreground agent refreshes. */
const FOREGROUND_REFRESH_MIN_INTERVAL_MS = 2_000;
/** Throttle quota requests when opening panels or settings. */
const QUOTA_MIN_INTERVAL_MS = 60_000;
/** Fetch a snapshot after this much timeline silence in a running session. */
const WATCHDOG_IDLE_MS = 30_000;

type DirectoryFeed = {
  workspaces: PaseoWorkspace[];
  agents: PaseoAgent[];
};

/** Read-only workspace directory listing. */
export type WorkspaceDirectoryListing = {
  path: string;
  entries: { name: string; path: string; kind: 'file' | 'directory'; size: number; modifiedAt: string }[];
};

/** Workspace file result matching DaemonClient.readFile without revision. */
export type WorkspaceFileRead = {
  bytes: Uint8Array;
  kind: FileKind;
  mime: string;
  size: number;
  path: string;
  modifiedAt: string;
};

type PendingTimelineWrite = {
  cursor: CachedCursor;
  changes: Map<string, TimelineItem>;
  snapshot?: TimelineItem[];
  conversation: Conversation;
};

type ActiveSend = {
  controller: AbortController;
  phase: 'reading' | 'uploading' | 'sending';
  createdAgent: boolean;
};

/** Pending live chunks for a single applyTimelineItems call per conversation. */
type LiveTimelineBuffer = {
  items: TimelineItem[];
  cancel: (() => void) | null;
};

type HostSync = {
  api: PaseoApi;
  client: MobileDaemonClient;
  subscriptions: Map<string, () => void>;
  cursors: Map<string, CachedCursor>;
  workspaces: PaseoWorkspace[];
  agents: Map<string, PaseoAgent>;
  providers: Provider[];
  directoryAgentDeltas: Map<string, PaseoAgent | null>;
  directoryWorkspaceDeltas: Map<string, PaseoWorkspace | null>;
  directoryPromise: Promise<DirectoryFeed> | null;
  directoryReady: boolean;
  lastDirectoryGeneration: number | null;
  profileRequest?: symbol;
  reconnectPending: boolean;
  activeTurns: Map<string, { id?: string; startedAt: number }>;
  sendControllers: Map<string, ActiveSend>;
  timelineRefetches: Map<string, Promise<void>>;
  pendingWrites: Map<string, PendingTimelineWrite>;
  persistTimer: ReturnType<typeof setTimeout> | null;
  persistPromise: Promise<void>;
};

type HostSyncRequest = { snapshot: HostConnectionSnapshot; dirty: boolean; running: Promise<void> | null };

export type DataRuntimeDependencies = {
  pool: Pick<PaseoConnectionPool, 'start' | 'getSnapshot' | 'getClient' | 'subscribe' | 'setFocusedAgent'>;
  openCache?: () => Promise<TetherCache>;
  createApi?: (client: MobileDaemonClient) => PaseoApi;
  uploadAttachment?: typeof uploadAttachment;
  now?: () => number;
  uuid?: () => string;
  /** Schedule a cancellable live flush via setTimeout(16ms) by default. */
  scheduleFlush?: (callback: () => void) => () => void;
  /** Schedule cancellable startup warmup via setTimeout(delayMs) by default. */
  scheduleTask?: (callback: () => void, delayMs: number) => () => void;
};

export class PaseoDataRuntime {
  private readonly deps: DataRuntimeDependencies;
  private cache: TetherCache | null = null;
  private readonly hosts = new Map<string, HostSync>();
  private readonly hostSyncs = new Map<string, HostSyncRequest>();
  private readonly hostCleanupPromises = new Map<string, Promise<void>>();
  private readonly pendingArchiveConversations = new Map<string, Conversation>();
  private readonly pendingPreferences = new Map<string, unknown>();
  /** Cursors hydrated from SQLite; each host seeds its own map from the conversations it owns. */
  private readonly hydratedCursors = new Map<string, CachedCursor>();
  /** Stream events that arrive while a timeline page is in flight, replayed after it applies. */
  private readonly timelineEventBuffers = new Map<string, PaseoAgentTimelineEvent[]>();
  /** Batch pending live chunks per session once per frame via bufferLiveItems and flushLiveTimeline. */
  private readonly liveTimelines = new Map<string, LiveTimelineBuffer>();
  private readonly timelineLru = new Map<string, { host: HostSync; conversationId: string }>();
  private readonly loadingOlder = new Map<string, object>();
  /** Share in-flight warmup reads with session opens. */
  private readonly timelinePrefetches = new Map<string, Promise<void>>();
  private cancelWarmup: (() => void) | null = null;
  private readonly permissionResponses = new Map<string, Promise<void>>();
  private readonly imageFetches = new Map<string, Promise<string | null>>();
  /** Per-host quota and last fetch time with a 60-second minimum interval. */
  private readonly quotaCache = new Map<string, { at: number; quotas: ProviderQuota[] }>();
  /** One outgoing queue subscription per open conversation. */
  private readonly queueSubscriptions = new Map<string, () => void>();
  /** Cache commands by host, session, provider, model and mode so model changes trigger refetches. */
  private readonly slashCommands = new Map<string, SlashCommand[]>();
  /** Track the last timeline event per session for the watchdog. */
  private readonly lastTimelineEventAt = new Map<string, number>();
  private readonly finishedTurns = new Map<string, { id?: string; serverTime?: number }>();
  private foregroundRefreshAt = Number.NEGATIVE_INFINITY;
  private appFocused = true;
  private watchdogCancel: (() => void) | null = null;
  private watchdogAgentId: string | null = null;
  private unsubscribePool: (() => void) | null = null;
  private unsubscribeApp: (() => void) | null = null;
  private startPromise: Promise<void> | null = null;
  private started = false;
  private stopped = false;

  constructor(deps: DataRuntimeDependencies) {
    this.deps = deps;
  }

  async start(): Promise<void> {
    if (this.startPromise) return this.startPromise;
    if (this.started && !this.stopped) return;
    this.stopped = false;
    this.startPromise = this.startInternal();
    try {
      await this.startPromise;
      this.started = true;
    } finally {
      this.startPromise = null;
    }
  }

  async send(
    conversationId: string,
    text: string,
    attachments: Attachment[] = [],
    onAttachmentUpdate?: (id: string, update: Partial<Attachment>) => void,
    suppliedMessageId?: string,
  ): Promise<void> {
    // Flush buffered chunks before inserting the optimistic message to preserve order.
    this.flushLiveTimeline(conversationId);
    let conversation = useApp.getState().conversations[conversationId];
    if (!conversation) throw new Error('conversation_not_found');
    const client = this.deps.pool.getClient(conversation.hostId);
    const host = this.hosts.get(conversation.hostId);
    if (!client || !host) throw new Error('host_offline');
    if (host.sendControllers.has(conversationId)) throw new Error('send_already_in_progress');

    const controller = new AbortController();
    const send: ActiveSend = { controller, phase: 'reading', createdAgent: false };
    host.sendControllers.set(conversationId, send);
    this.activateTimeline(conversation.hostId, host, host.agents.get(conversationId));
    const behavior: SendBehavior = useApp.getState().settings.sendBehavior;
    // When supported and enabled during a run, queue on the daemon and show only the tray entry.
    const queueing = conversation.status !== 'idle' && supportsAgentMessageQueue(client) && behavior === 'queue';
    const clientMessageId = suppliedMessageId ?? this.uuid();
    if (!queueing) {
      const optimistic: UserItem = {
        kind: 'user',
        id: clientMessageId,
        clientMessageId,
        createdAt: this.now(),
        text,
        sendStatus: 'sending',
        ...(conversation.status !== 'idle' && behavior === 'steer' ? { continuesTimelineTurn: true } : {}),
        ...(attachments.length ? { attachments: attachments.map((attachment) => ({ ...attachment, uploadStatus: 'pending' as const, progress: 0 })) } : {}),
      };
      this.applyTimelineItems(conversationId, [optimistic]);
      useApp.getState().setStatus(conversationId, 'running');
    }
    this.queueCurrentConversation(host, conversationId);

    const originalConversationId = conversationId;
    try {
      let handle = host.api.agents.ref(host.agents.get(conversationId) ?? conversationId);
      if (!host.agents.has(conversationId)) {
        const workspace = useApp.getState().workspaces.find((entry) => entry.id === conversation.workspaceId);
        if (!workspace) throw new Error('workspace_not_found');
        if (!conversation.config.provider || !conversation.config.modelId) throw new Error('provider_model_unavailable');
        // Pass the selected workspace explicitly. With cwd alone the daemon may create another record
        // and the conversation disappears from this workspace's sidebar after restart.
        handle = await host.api.workspaces.ref(workspace.id).agents.create({
          idempotencyKey: conversation.creationKey ?? conversationId,
          // Leave title generation to the daemon to keep localized placeholders out of remote data.
          ...(conversation.title ? { title: conversation.title } : {}),
          config: {
            provider: `${conversation.config.provider}/${conversation.config.modelId}`,
            ...(nonEmpty(conversation.config.modeId) ? { modeId: conversation.config.modeId } : {}),
            ...(nonEmpty(conversation.config.thinkingId) ? { thinkingOptionId: conversation.config.thinkingId } : {}),
            ...conversation.launch,
          },
        });
        const createdAgent = handle.current() ?? (await handle.refresh())?.agent;
        if (!createdAgent) throw new Error('agent_create_missing_snapshot');
        send.createdAgent = true;
        const oldId = conversationId;
        if (createdAgent.id !== oldId) {
          const latest = useApp.getState().conversations[oldId] ?? conversation;
          conversation = {
            ...mapAgentConversation(
              latest.hostId,
              latest.workspaceId,
              createdAgent,
              useApp.getState().providersByHost[latest.hostId]?.find((entry) => entry.id === createdAgent.provider),
              latest.items,
            ),
            creationKey: undefined,
          };
          useApp.getState().replaceConversationId(oldId, conversation);
          host.pendingWrites.delete(oldId);
          this.discardLiveTimeline(oldId);
          host.cursors.delete(oldId);
          await this.cache?.removeConversation(oldId);
          conversationId = createdAgent.id;
          host.sendControllers.delete(oldId);
          host.sendControllers.set(conversationId, send);
        } else {
          conversation = { ...conversation, creationKey: undefined, launch: undefined };
          useApp.getState().upsertConversation(conversation);
        }
        host.agents.set(createdAgent.id, createdAgent);
        this.activateTimeline(conversation.hostId, host, createdAgent);
      }

      const uploaded = [];
      for (const attachment of attachments) {
        throwIfAborted(controller.signal);
        const currentAttachment = useApp.getState().conversations[conversationId]?.items
          .find((item) => item.id === clientMessageId);
        const currentValue = currentAttachment?.kind === 'user'
          ? currentAttachment.attachments?.find((entry) => entry.id === attachment.id) ?? attachment
          : attachment;
        const upload = this.deps.uploadAttachment ?? uploadAttachment;
        const result = await upload(client, currentValue, {
          signal: controller.signal,
          onUpdate: (update) => {
            if (update.uploadStatus === 'uploading') send.phase = 'uploading';
            if (update.uploadStatus === 'reading') send.phase = 'reading';
            onAttachmentUpdate?.(attachment.id, update);
            this.patchOptimisticAttachment(conversationId, clientMessageId, attachment.id, update);
          },
        });
        if (attachment.kind === 'image' && currentValue.uri) {
          void persistLocalImageUri(result.id, currentValue.uri, result.mimeType, result.fileName).then((persistedUri) => {
            if (persistedUri) {
              this.patchOptimisticAttachment(conversationId, clientMessageId, attachment.id, { uri: persistedUri });
            }
          });
        }
        uploaded.push(result);
      }

      throwIfAborted(controller.signal);
      send.phase = 'sending';
      await handle.send(text, {
        messageId: clientMessageId,
        // Use the configured behavior during runs. The daemon ignores it while idle.
        activeTurnBehavior: behavior,
        ...(uploaded.length ? { attachments: uploaded } : {}),
      });
      const current = useApp.getState().conversations[conversationId];
      const userItem = current?.items.find((item) => item.id === clientMessageId);
      if (userItem?.kind === 'user') this.patchItem(conversationId, clientMessageId, { sendStatus: 'sent', sendError: undefined });
      this.queueCurrentConversation(host, conversationId);
    } catch (error) {
      const current = useApp.getState().conversations[conversationId];
      const failedItem = current?.items.find((item) => item.id === clientMessageId);
      if (failedItem?.kind === 'user') this.patchItem(conversationId, clientMessageId, { sendStatus: 'failed', sendError: sendErrorCode(error) });
      if (current) {
        useApp.getState().setStatus(conversationId, this.currentStatus(host, conversationId));
        this.queueCurrentConversation(host, conversationId);
      }
      throw error;
    } finally {
      host.sendControllers.delete(originalConversationId);
      host.sendControllers.delete(conversationId);
      this.enforceTimelineLimit();
    }
  }

  async retrySend(conversationId: string, itemId: string, onAttachmentUpdate?: (id: string, update: Partial<Attachment>) => void): Promise<void> {
    this.flushLiveTimeline(conversationId);
    const conversation = useApp.getState().conversations[conversationId];
    const item = conversation?.items.find((entry) => entry.id === itemId);
    if (!conversation || item?.kind !== 'user' || item.sendStatus !== 'failed') throw new Error('message_not_retryable');
    await this.send(conversationId, item.text, item.attachments ?? [], onAttachmentUpdate, item.clientMessageId ?? item.id);
  }

  async cancel(conversationId: string): Promise<void> {
    this.flushLiveTimeline(conversationId);
    const conversation = useApp.getState().conversations[conversationId];
    if (!conversation) return;
    const host = this.hosts.get(conversation.hostId);
    const activeSend = host?.sendControllers.get(conversationId);
    if (activeSend) {
      if (activeSend.phase === 'uploading') throw new Error('paseo_upload_not_cancellable');
      if (activeSend.phase === 'sending') throw new Error('message_send_in_progress');
      activeSend.controller.abort(new Error('attachment_upload_canceled'));
      return;
    }
    const client = this.deps.pool.getClient(conversation.hostId);
    if (!client) return;
    const active = host?.activeTurns.get(conversationId);
    const snapshotTurn = host?.agents.get(conversationId)?.activeTurn;
    if (!active && snapshotTurn === null) {
      this.reconcileIdle(conversationId);
      return;
    }
    const turnId = active?.id ?? snapshotTurn?.turnId;
    await cancelAgent(client, conversationId);
    this.finishTurn(conversationId, host, 'canceled', this.now(), turnId);
  }

  supportsWorkspacePinning(hostId: string): boolean {
    const info = this.deps.pool.getClient(hostId)?.getLastServerInfoMessage();
    return info?.features?.workspacePinning === true && (!info.permissions || info.permissions.includes('workspace.manage'));
  }

  supportsWorkspaceManagement(hostId: string): boolean {
    const info = this.deps.pool.getClient(hostId)?.getLastServerInfoMessage();
    // No dedicated title/archive flags. Only manage daemon workspaces, never legacy synthesized ones.
    return info?.features?.workspaceMultiplicity === true
      && (!info.permissions || info.permissions.includes('workspace.manage') || info.permissions.includes('hub.execute'));
  }

  private workspaceTarget(hostId: string, workspaceId: string) {
    const host = this.hosts.get(hostId);
    if (!host || !useApp.getState().hosts.some((h) => h.id === hostId && h.online)) throw new Error('host_offline');
    const before = host.workspaces.find((entry) => entry.id === workspaceId);
    if (!before) throw new Error('workspace_not_found');
    return { host, before, handle: host.api.workspaces.ref(workspaceId) };
  }

  async setWorkspacePinned(hostId: string, workspaceId: string, pinned: boolean): Promise<void> {
    if (!this.supportsWorkspacePinning(hostId)) return;
    const { host, before, handle } = this.workspaceTarget(hostId, workspaceId);
    const { pinnedAt } = await handle.setPinned(pinned);
    // Subscriptions can beat RPC responses. Preserve newer pins and never revive removed workspaces.
    if (this.hosts.get(hostId) !== host) return;
    const current = host.workspaces.find((entry) => entry.id === workspaceId);
    if (current && current.pinnedAt === before.pinnedAt && current.pinnedAt !== pinnedAt) {
      this.onWorkspaceUpdate(host, { kind: 'upsert', workspace: { ...current, pinnedAt } });
    }
  }

  async renameWorkspace(hostId: string, workspaceId: string, name: string): Promise<void> {
    if (!this.supportsWorkspaceManagement(hostId)) throw new Error('workspace_management_unsupported');
    const { host, before, handle } = this.workspaceTarget(hostId, workspaceId);
    if (!name.trim()) throw new Error('workspace_title_empty');
    const { title } = await handle.setTitle(name.trim());
    if (!title) throw new Error('workspace_title_empty');
    if (this.hosts.get(hostId) !== host) return;
    const current = host.workspaces.find((entry) => entry.id === workspaceId);
    if (current && current.name === before.name && current.title === before.title && current.title !== title) {
      this.onWorkspaceUpdate(host, { kind: 'upsert', workspace: { ...current, title, name: title } });
    }
  }

  async archiveWorkspace(hostId: string, workspaceId: string): Promise<void> {
    if (!this.supportsWorkspaceManagement(hostId)) throw new Error('workspace_management_unsupported');
    const { host, before, handle } = this.workspaceTarget(hostId, workspaceId);
    const result = await handle.archive();
    // Unlike setTitle, archive resolves even when the daemon rejects or cancels it.
    if (result.error || !result.archivedAt || result.workspaceId !== workspaceId) throw new Error('workspace_archive_failed');
    if (this.hosts.get(hostId) !== host) return;
    const current = host.workspaces.find((entry) => entry.id === workspaceId);
    if (current === before || current?.archivingAt) {
      this.onWorkspaceUpdate(host, { kind: 'remove', id: workspaceId });
    }
  }

  async persistWorkspace(hostId: string, workspaceId: string): Promise<void> {
    const state = useApp.getState();
    const hostWorkspaceIds = new Set(
      state.workspaces.filter((workspace) => workspace.hostId === hostId).map((workspace) => workspace.id),
    );
    hostWorkspaceIds.add(workspaceId);
    const usedByHost: Record<string, number> = {};
    for (const id of hostWorkspaceIds) {
      const ts = state.workspaceUsedAt[id];
      if (typeof ts === 'number' && ts > 0) usedByHost[id] = ts;
    }
    if (!usedByHost[workspaceId]) usedByHost[workspaceId] = this.now();
    await Promise.all([
      this.persistPreference(`workspace:${hostId}`, workspaceId),
      this.persistPreference(`workspace-used:${hostId}`, usedByHost),
    ]);
  }

  async loadProfiles(hostId: string): Promise<void> {
    const host = this.hosts.get(hostId);
    if (!host || this.stopped || host.client.getLastServerInfoMessage()?.features?.agentProfiles !== true) return;
    const request = Symbol();
    host.profileRequest = request;
    try {
      // Only project agentProfiles: daemon config also contains unrelated private settings.
      const { config: { agentProfiles } } = await host.api.config.get();
      if (!this.stopped && this.hosts.get(hostId) === host && host.profileRequest === request) {
        useApp.getState().setProfiles(hostId, mapProfiles(agentProfiles));
      }
    } catch {
      // Keep the last successful snapshot; opening the sheet retries.
    }
  }

  private syncProfiles(hostId: string, host: HostSync): void {
    const key = 'profiles';
    if (host.client.getLastServerInfoMessage()?.features?.agentProfiles !== true) {
      host.profileRequest = undefined;
      host.subscriptions.get(key)?.();
      host.subscriptions.delete(key);
      if (useApp.getState().profilesByHost[hostId]) useApp.getState().setProfiles(hostId, []);
      return;
    }
    if (!host.subscriptions.has(key)) {
      const events = host.api.observeEvents(['status.daemon_config_changed']);
      const unsubscribe = events.subscribe({
        snapshot: () => {},
        update: () => { void this.loadProfiles(hostId); },
      });
      host.subscriptions.set(key, () => {
        unsubscribe();
        void events.release().catch(() => undefined);
      });
    }
    void this.loadProfiles(hostId);
  }

  async persistConfig(hostId: string, config: AgentConfig): Promise<void> {
    await this.persistPreference(`config:${hostId}`, config);
  }

  async persistSettings(settings: {
    theme?: 'system' | 'light' | 'dark';
    haptics?: boolean;
    language?: LanguageSetting;
    sendBehavior?: SendBehavior;
    quotaDisplay?: QuotaDisplay;
  }): Promise<void> {
    await Promise.all(Object.entries(settings).map(([key, value]) => this.persistPreference(`settings:${key}`, value)));
  }

  private async persistPreference(key: string, value: unknown): Promise<void> {
    this.pendingPreferences.set(key, value);
    if (this.cache) await this.cache.putPreference(key, value);
  }

  async renameConversation(conversationId: string, title: string): Promise<void> {
    const conversation = useApp.getState().conversations[conversationId];
    if (!conversation) throw new Error('conversation_not_found');
    const client = this.deps.pool.getClient(conversation.hostId);
    if (!client) throw new Error('host_offline');
    const previousTitle = conversation.title;
    useApp.getState().rename(conversationId, title);
    try {
      await updateAgentName(client, conversationId, title);
      const host = this.hosts.get(conversation.hostId);
      const agent = host?.agents.get(conversationId);
      if (agent && host) host.agents.set(conversationId, { ...agent, title });
      const updated = useApp.getState().conversations[conversationId];
      if (updated) await this.cache?.putConversation(updated);
    } catch (error) {
      useApp.getState().rename(conversationId, previousTitle);
      throw error;
    }
  }

  async archiveConversation(conversationId: string, fallback?: Conversation): Promise<void> {
    // Flush pending chunks so the archived snapshot contains the full text.
    this.flushLiveTimeline(conversationId);
    const conversation = useApp.getState().conversations[conversationId] ?? fallback;
    if (!conversation) return;
    const host = this.hosts.get(conversation.hostId);
    const isLocalDraft = !!conversation.creationKey || conversationId.startsWith('draft-');
    if (!isLocalDraft) {
      if (!host) throw new Error('host_offline');
      await host.api.agents.ref(conversationId).archive();
    }
    host?.agents.delete(conversationId);
    this.pendingArchiveConversations.delete(conversationId);
    if (host) this.releaseTimeline(host, conversationId);
    useApp.getState().removeConversation(conversationId);
    host?.cursors.delete(conversationId);
    await this.cache?.removeConversation(conversationId);
  }

  beginArchiveConversation(conversationId: string): Conversation | undefined {
    const conversation = useApp.getState().conversations[conversationId];
    if (!conversation) return undefined;
    this.pendingArchiveConversations.set(conversationId, conversation);
    return useApp.getState().removeConversation(conversationId);
  }

  restoreArchivedConversation(conversation: Conversation): void {
    this.pendingArchiveConversations.delete(conversation.id);
    if (useApp.getState().hosts.some((host) => host.id === conversation.hostId)) useApp.getState().restore(conversation);
  }

  async commitArchiveConversation(conversation: Conversation): Promise<void> {
    try {
      await this.archiveConversation(conversation.id, conversation);
    } catch (error) {
      const archiveRequestFailed = this.pendingArchiveConversations.has(conversation.id);
      this.pendingArchiveConversations.delete(conversation.id);
      if (archiveRequestFailed && useApp.getState().hosts.some((host) => host.id === conversation.hostId)) {
        useApp.getState().restore(conversation);
      }
      throw error;
    }
  }

  async loadOlder(conversationId: string): Promise<void> {
    if (this.loadingOlder.has(conversationId)) return;
    this.flushLiveTimeline(conversationId);
    const conversation = useApp.getState().conversations[conversationId];
    const host = conversation ? this.hosts.get(conversation.hostId) : undefined;
    const cursor = host?.cursors.get(conversationId);
    if (!conversation || !host || !cursor?.hasOlder || host.timelineRefetches.has(conversationId)) return;
    const request = {};
    this.loadingOlder.set(conversationId, request);
    try {
      const result = await host.api.agents.ref(conversationId).timeline.refetch({
        direction: 'before',
        cursor: { epoch: cursor.epoch, seq: cursor.minSeq },
        limit: 80,
        projection: 'projected',
      });
      // Flush chunks received during the request and merge against fresh state to preserve newer text.
      this.flushLiveTimeline(conversationId);
      const latest = this.conversation(conversationId);
      const latestCursor = host.cursors.get(conversationId);
      if (!latest || this.loadingOlder.get(conversationId) !== request || this.hosts.get(conversation.hostId) !== host || latestCursor?.epoch !== cursor.epoch
        || host.timelineRefetches.has(conversationId)) return;
      if (result.reset || result.gap || result.staleCursor || result.epoch !== latestCursor.epoch) {
        this.refetchOpenTimeline(conversation.hostId, host, conversationId, true);
        return;
      }
      this.applyTimelinePages(host, latest, [{ page: result, direction: 'before' }]);
    } finally {
      if (this.loadingOlder.get(conversationId) === request) this.loadingOlder.delete(conversationId);
    }
  }

  async updateConfiguration(conversationId: string, patch: { modelId?: string; thinkingId?: string; modeId?: string }): Promise<void> {
    const conversation = useApp.getState().conversations[conversationId];
    if (!conversation) return;
    const client = this.deps.pool.getClient(conversation.hostId);
    if (!client) throw new Error('host_offline');
    const safePatch = Object.fromEntries(Object.entries(patch).filter(([, value]) => nonEmpty(value))) as typeof patch;
    if (!Object.keys(safePatch).length) return;
    await updateAgentConfiguration(client, conversationId, safePatch);
    useApp.getState().setConversationConfig(conversationId, safePatch);
    const host = this.hosts.get(conversation.hostId);
    if (host) this.queueCurrentConversation(host, conversationId);
  }

  respondToPermission(conversationId: string, requestId: string, decision: PermissionDecision): Promise<void> {
    const key = `${conversationId}:${requestId}`;
    const pending = this.permissionResponses.get(key);
    if (pending) return pending;

    const conversation = useApp.getState().conversations[conversationId];
    const host = conversation ? this.hosts.get(conversation.hostId) : undefined;
    if (!conversation || !host) return Promise.resolve();

    const request = (async () => {
      await host.api.agents.ref(conversationId).respondToPermission({
        requestId,
        response: permissionResponsePayload(decision),
      });
      const item = useApp.getState().conversations[conversationId]?.items.find((entry) => entry.id === `permission:${requestId}`);
      if (item?.kind === 'permission') {
        this.patchItem(conversationId, item.id, {
          status: decision.behavior === 'allow' ? 'allowed' : 'denied',
          ...(decision.answers ? { answers: decision.answers } : {}),
        });
      }
      this.consumePendingPermission(host, conversationId, requestId);
      useApp.getState().setStatus(conversationId, host.agents.get(conversationId)?.pendingPermissions.length ? 'permission' : 'running');
    })();
    let trackedRequest: Promise<void>;
    trackedRequest = request.finally(() => {
      if (this.permissionResponses.get(key) === trackedRequest) this.permissionResponses.delete(key);
    });
    this.permissionResponses.set(key, trackedRequest);
    return trackedRequest;
  }

  async searchCachedConversations(hostId: string, workspaceId: string, query: string): Promise<Record<string, string>> {
    const trimmed = query.trim();
    if (!trimmed || !hostId || !workspaceId) return {};
    const inMemory: Record<string, string> = {};
    for (const conv of Object.values(useApp.getState().conversations)) {
      if (conv.hostId !== hostId || conv.workspaceId !== workspaceId || conv.items.length === 0) continue;
      const snippet = searchItemsSnippet(conv.items, trimmed);
      if (snippet) inMemory[conv.id] = snippet;
    }
    const cached = await this.cache?.searchTimelineConversations(hostId, workspaceId, trimmed).catch(() => ({})) ?? {};
    return { ...cached, ...inMemory };
  }

  /**
   * Read over the existing WebSocket so relay connections work without daemon HTTP access.
   * Limit previews to 2 MB by default and downloads to 50 MB.
   */
  async readWorkspaceFile(
    target: { hostId: string; cwd: string; path: string },
    maxBytes = FILE_PREVIEW_MAX_BYTES,
    timeoutMs = 20_000,
  ): Promise<WorkspaceFileRead> {
    if (!target.cwd) throw new Error('workspace_missing');
    const client = this.deps.pool.getClient(target.hostId);
    if (!client) throw new Error('host_offline');
    const result = await readFile(client, target.cwd, target.path, maxBytes, timeoutMs);
    return {
      bytes: result.bytes,
      kind: result.kind,
      mime: result.mime,
      size: result.size,
      path: result.path,
      modifiedAt: result.modifiedAt,
    };
  }

  /** Empty rows alone cannot distinguish loading from a confirmed empty first page. */
  hasLoadedTimeline(conversationId: string): boolean {
    const conversation = this.conversation(conversationId);
    return !!conversation && !this.hydratedCursors.has(conversationId)
      && this.hosts.get(conversation.hostId)?.cursors.has(conversationId) === true;
  }

  retryOpenTimeline(conversationId: string): void {
    const conversation = useApp.getState().conversations[conversationId];
    const host = conversation ? this.hosts.get(conversation.hostId) : undefined;
    if (!conversation || !host) return;
    useApp.getState().setTimelineError(conversationId, false);
    this.refetchOpenTimeline(conversation.hostId, host, conversationId);
  }

  /** Request a fresh agent snapshot from the error banner. */
  async refreshAgent(conversationId: string): Promise<void> {
    const conversation = useApp.getState().conversations[conversationId];
    const host = conversation ? this.hosts.get(conversation.hostId) : undefined;
    if (!conversation) throw new Error('conversation_not_found');
    if (!host) throw new Error('host_offline');
    await this.refreshAgentSnapshot(conversation.hostId, host, conversationId);
  }

  /** Keep usage in memory and restore it from the agent snapshot on open. */
  private setConversationUsage(conversationId: string, usage: ProtocolUsage): void {
    const conversation = useApp.getState().conversations[conversationId];
    if (!conversation) return;
    const next = mapUsage(usage);
    if (!next || sameUsage(conversation.usage, next)) return;
    useApp.getState().upsertConversation({ ...conversation, usage: next });
  }

  /**
   * Cache provider quota windows and query the daemon at most once per minute by default.
   * Callers can simply omit quotas on failure.
   */
  async loadProviderQuota(hostId: string, options: { force?: boolean } = {}): Promise<ProviderQuota[]> {
    const cached = this.quotaCache.get(hostId);
    const now = this.now();
    if (cached && !options.force && now - cached.at < QUOTA_MIN_INTERVAL_MS) return cached.quotas;
    const host = this.hosts.get(hostId);
    if (!host) throw new Error('host_offline');
    const result = await host.api.providers.listUsage();
    const quotas = result.providers.map(mapProviderQuota);
    this.quotaCache.set(hostId, { at: now, quotas });
    useApp.getState().setQuota(hostId, quotas);
    return quotas;
  }

  /** Subscribe to the outgoing queue only for the currently open session. */
  private subscribeQueue(host: HostSync, conversationId: string): void {
    if (this.queueSubscriptions.has(conversationId)) return;
    const client = this.deps.pool.getClient(this.hostIdFor(host));
    if (!client || !supportsAgentMessageQueue(client)) return;
    let store: ReturnType<MobileDaemonClient['agentQueue']>;
    try {
      store = client.agentQueue(conversationId);
    } catch {
      return;
    }
    const publish = () => {
      const snapshot = store.getSnapshot();
      const items = snapshot.data?.items ?? [];
      const delivered = deliveredMessageIds(useApp.getState().conversations[conversationId]?.items ?? []);
      useApp.getState().setQueue(
        conversationId,
        items.map(mapQueuedMessage).filter((item) => !delivered.has(item.id)),
      );
    };
    const unsubscribe = store.subscribe(publish);
    this.queueSubscriptions.set(conversationId, unsubscribe);
    publish();
  }

  private consumeDeliveredQueue(conversationId: string, items: readonly TimelineItem[]): void {
    const state = useApp.getState();
    const queue = state.queues[conversationId];
    if (!queue?.length) return;
    const delivered = deliveredMessageIds(items);
    const remaining = queue.filter((item) => !delivered.has(item.id));
    if (remaining.length !== queue.length) state.setQueue(conversationId, remaining);
  }

  private releaseQueue(conversationId: string): void {
    const unsubscribe = this.queueSubscriptions.get(conversationId);
    if (!unsubscribe) return;
    this.queueSubscriptions.delete(conversationId);
    unsubscribe();
    useApp.getState().setQueue(conversationId, []);
  }

  /**
   * Withdraw a queued message for editing or deletion, returning it with uploaded attachments.
   * Return null if sending has already started.
   */
  async withdrawQueuedMessage(conversationId: string, messageId: string): Promise<QueuedMessage | null> {
    const conversation = useApp.getState().conversations[conversationId];
    if (!conversation) throw new Error('conversation_not_found');
    const client = this.deps.pool.getClient(conversation.hostId);
    if (!client) throw new Error('host_offline');
    const result = await client.withdrawAgentQueueItem(conversationId, messageId);
    return result.withdrawn ? mapQueuedMessage(result.item) : null;
  }

  /**
   * List commands and skills for the current session or draft. Cache by session and configuration.
   * Changing model, provider or mode triggers a fresh lookup.
   */
  async listSlashCommands(input: {
    hostId: string;
    conversationId?: string;
    cwd: string;
    config: AgentConfig;
  }): Promise<SlashCommand[]> {
    const agentId = input.conversationId
      ? this.hosts.get(input.hostId)?.agents.get(input.conversationId)?.id ?? ''
      : '';
    const cacheKey = [
      input.hostId,
      agentId || 'draft',
      input.cwd,
      input.config.provider,
      input.config.modelId,
      input.config.thinkingId,
      input.config.modeId,
    ].join('\u0000');
    const cached = this.slashCommands.get(cacheKey);
    if (cached) return cached;
    const client = this.deps.pool.getClient(input.hostId);
    if (!client) throw new Error('host_offline');
    const payload = await client.listCommands({
      agentId,
      ...(agentId
        ? {}
        : {
          draftConfig: {
            provider: input.config.provider,
            cwd: input.cwd,
            ...(nonEmpty(input.config.modelId) ? { model: input.config.modelId } : {}),
            ...(nonEmpty(input.config.modeId) ? { modeId: input.config.modeId } : {}),
            ...(nonEmpty(input.config.thinkingId) ? { thinkingOptionId: input.config.thinkingId } : {}),
          },
        }),
    });
    if (payload.error) throw new Error(payload.error);
    const commands: SlashCommand[] = payload.commands.map((command) => ({
      name: command.name,
      description: command.description,
      argumentHint: command.argumentHint,
      ...(command.kind ? { kind: command.kind } : {}),
    }));
    if (this.slashCommands.size >= 32) this.slashCommands.clear();
    this.slashCommands.set(cacheKey, commands);
    return commands;
  }

  /** List directory contents relative to cwd. Use '.' for the root. */
  async listWorkspaceDirectory(target: { hostId: string; cwd: string; path: string }): Promise<WorkspaceDirectoryListing> {
    if (!target.cwd) throw new Error('workspace_missing');
    const client = this.deps.pool.getClient(target.hostId);
    if (!client) throw new Error('host_offline');
    const listing = await client.listDirectory(target.cwd, target.path || '.');
    return { path: listing.path, entries: listing.entries };
  }

  async ensureImageUri(conversationId: string, attachment: Attachment): Promise<string | null> {
    if (attachment.kind !== 'image') return null;
    const cacheKey = attachment.uploaded?.id ?? attachment.id;
    const cached = findCachedImageUri(cacheKey, attachment.mimeType, attachment.name);
    if (cached) {
      this.patchAttachmentUri(conversationId, attachment.id, attachment.uploaded?.id, cached);
      return cached;
    }
    const remotePath = attachment.uploaded?.path;
    if (!remotePath) return null;
    const inflight = this.imageFetches.get(cacheKey);
    if (inflight) return inflight;

    const task = (async () => {
      const conversation = useApp.getState().conversations[conversationId];
      if (!conversation) return null;
      const client = this.deps.pool.getClient(conversation.hostId);
      if (!client) return null;
      const workspace = useApp.getState().workspaces.find((entry) => entry.id === conversation.workspaceId);
      const { dir, base } = splitRemotePath(remotePath);
      let fileResult: Awaited<ReturnType<typeof readFile>> | null = null;
      if (workspace?.path) {
        try {
          fileResult = await readFile(client, workspace.path, remotePath);
        } catch {
          fileResult = null;
        }
      }
      if (!fileResult && dir) {
        try {
          fileResult = await readFile(client, dir, base || remotePath);
        } catch {
          fileResult = null;
        }
      }
      if (!fileResult?.bytes.byteLength) return null;
      const localUri = await saveCachedImageBytes(
        cacheKey,
        fileResult.bytes,
        fileResult.mime || attachment.mimeType,
        attachment.name,
      );
      if (!localUri) return null;
      this.patchAttachmentUri(conversationId, attachment.id, attachment.uploaded?.id, localUri);
      return localUri;
    })().finally(() => {
      if (this.imageFetches.get(cacheKey) === task) this.imageFetches.delete(cacheKey);
    });
    this.imageFetches.set(cacheKey, task);
    return task;
  }

  async stop(): Promise<void> {
    this.stopped = true;
    this.cancelWarmup?.();
    this.cancelWarmup = null;
    this.cancelWatchdog();
    this.unsubscribePool?.();
    this.unsubscribePool = null;
    this.unsubscribeApp?.();
    this.unsubscribeApp = null;
    // Flush buffered chunks and cancel timers before persisting pending writes.
    this.flushAllLiveTimelines();
    await Promise.all([...this.hosts.values()].map((host) => this.flushHostWrites(host)));
    for (const unsubscribe of [...this.queueSubscriptions.values()]) unsubscribe();
    this.queueSubscriptions.clear();
    for (const host of this.hosts.values()) {
      for (const unsubscribe of host.subscriptions.values()) unsubscribe();
      await host.api.dispose().catch(() => undefined);
    }
    this.hosts.clear();
    this.timelineLru.clear();
    this.timelineEventBuffers.clear();
    this.timelinePrefetches.clear();
    this.hostSyncs.clear();
    this.lastTimelineEventAt.clear();
    this.finishedTurns.clear();
    this.started = false;
  }

  private async startInternal(): Promise<void> {
    this.cache = await (this.deps.openCache ?? openTetherCache)();
    const cached = await this.cache.hydrate();
    this.reportFocusedAgent();
    this.hydratedCursors.clear();
    for (const [conversationId, cursor] of Object.entries(cached.cursors)) this.hydratedCursors.set(conversationId, cursor);
    const preferences = { ...cached.preferences, ...Object.fromEntries(this.pendingPreferences) };
    const workspaceByHost = Object.fromEntries(
      Object.entries(preferences)
        .filter(([key, value]) => key.startsWith('workspace:') && typeof value === 'string')
        .map(([key, value]) => [key.slice('workspace:'.length), value]),
    ) as Record<string, string>;
    const workspaceUsedAt: Record<string, number> = {};
    for (const [key, value] of Object.entries(preferences)) {
      if (!key.startsWith('workspace-used:') || !value || typeof value !== 'object' || Array.isArray(value)) continue;
      for (const [workspaceId, ts] of Object.entries(value as Record<string, unknown>)) {
        if (typeof ts === 'number' && Number.isFinite(ts) && ts > 0) {
          workspaceUsedAt[workspaceId] = Math.max(workspaceUsedAt[workspaceId] ?? 0, ts);
        }
      }
    }
    const cachedConfigByHost = Object.fromEntries(
      Object.entries(preferences)
        .filter(([key, value]) => key.startsWith('config:') && isAgentConfig(value))
        .map(([key, value]) => [key.slice('config:'.length), value]),
    ) as Record<string, AgentConfig>;
    const settings = {
      ...(isTheme(preferences['settings:theme']) ? { theme: preferences['settings:theme'] } : {}),
      ...(typeof preferences['settings:haptics'] === 'boolean' ? { haptics: preferences['settings:haptics'] } : {}),
      ...(isLanguageSetting(preferences['settings:language']) ? { language: preferences['settings:language'] } : {}),
      ...(isSendBehavior(preferences['settings:sendBehavior']) ? { sendBehavior: preferences['settings:sendBehavior'] } : {}),
      ...(isQuotaDisplay(preferences['settings:quotaDisplay']) ? { quotaDisplay: preferences['settings:quotaDisplay'] } : {}),
    };
    useApp.getState().hydrate({ ...cached, workspaceByHost, workspaceUsedAt, cachedConfigByHost, settings });
    // Read timelines on demand and evict stale timelines and cursors on startup.
    void this.cache.evictTimelines().catch(() => undefined);
    await Promise.all([...this.pendingPreferences].map(([key, value]) => this.cache?.putPreference(key, value).catch(() => undefined)));
    await this.deps.pool.start();
    this.unsubscribePool = this.deps.pool.subscribe(() => {
      void this.syncPool(this.deps.pool.getSnapshot());
    });
    this.unsubscribeApp = useApp.subscribe((state, previous) => {
      if (state.activeId !== previous.activeId) {
        if (previous.activeId) {
          this.releaseQueue(previous.activeId);
          const conversation = previous.conversations[previous.activeId];
          const host = conversation ? this.hosts.get(conversation.hostId) : undefined;
          if (host) void this.flushConversationWrites(host, previous.activeId).catch(() => undefined);
        }
        if (state.activeId) void this.activateCurrentConversationTimeline(state.activeId);
        this.reportFocusedAgent();
      }
      const activeStatus = state.activeId ? state.conversations[state.activeId]?.status : undefined;
      const previousActiveStatus = previous.activeId ? previous.conversations[previous.activeId]?.status : undefined;
      if (state.activeId !== previous.activeId || activeStatus !== previousActiveStatus) this.syncWatchdog();
    });
    await this.syncPool(this.deps.pool.getSnapshot());
    if (useApp.getState().activeId) void this.activateCurrentConversationTimeline(useApp.getState().activeId!);
    this.scheduleWarmup();
  }

  /** Defer warmup without blocking start(). */
  private scheduleWarmup(): void {
    this.cancelWarmup?.();
    this.cancelWarmup = (this.deps.scheduleTask ?? scheduleTaskLater)(() => {
      this.cancelWarmup = null;
      void this.warmRecentTimelines();
    }, WARMUP_DELAY_MS);
  }

  /**
   * Prefetch recent empty timelines in the current host and workspace to avoid SQLite waits on open.
   * Read one at a time.
   */
  private async warmRecentTimelines(): Promise<void> {
    const state = useApp.getState();
    const hostId = state.hostId;
    const workspaceId = state.workspaceByHost[hostId];
    if (!hostId || !workspaceId) return;
    const candidates = Object.values(state.conversations)
      .filter((conversation) => conversation.hostId === hostId
        && conversation.workspaceId === workspaceId
        && conversation.items.length === 0)
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .slice(0, WARMUP_CONVERSATIONS);
    for (const conversation of candidates) {
      if (this.stopped) return;
      await this.prefetchTimeline(conversation.id);
    }
  }

  /**
   * Merge one cached timeline into the store without counting warmup as an open.
   * Skip LRU updates and leave cursor correction to hydrateConversationTimeline on open.
   */
  private prefetchTimeline(conversationId: string): Promise<void> {
    const inflight = this.timelinePrefetches.get(conversationId);
    if (inflight) return inflight;
    const task = (async () => {
      const cache = this.cache;
      if (!cache) return;
      const cached = await cache.readTimeline(conversationId).catch(() => [] as TimelineItem[]);
      if (!cached.length) return;
      // Read fresh state before the idempotent tail merge to include concurrent live items.
      const current = this.conversation(conversationId);
      if (!current) return;
      const cachedItems = hydrateCachedImageUris(cached);
      // Use older cached history as the base and append store entries, preferring the store on ID conflicts.
      // Reversing the order would put new streamed items before history.
      const items = current.items.length ? mergeTimelineItems(cachedItems, current.items, 'tail') : cachedItems;
      if (items !== current.items) useApp.getState().replaceTimeline(conversationId, items);
    })().catch(() => undefined).finally(() => {
      if (this.timelinePrefetches.get(conversationId) === task) this.timelinePrefetches.delete(conversationId);
    });
    this.timelinePrefetches.set(conversationId, task);
    return task;
  }

  /**
   * Report the visible conversation via client_heartbeat.focusedAgentId.
   * Send null for drafts without agent IDs. setAppVisible clears focus in the background.
   */
  private reportFocusedAgent(): void {
    const state = useApp.getState();
    const conversation = state.activeId ? state.conversations[state.activeId] : undefined;
    const agentId = conversation && !conversation.creationKey && !conversation.id.startsWith('draft-')
      ? conversation.id
      : null;
    const hostId = conversation?.hostId ?? (state.hostId || null);
    this.deps.pool.setFocusedAgent(agentId ? hostId : null, agentId);
  }

  /** Clear focus in the background. Restore it and refresh status on return. */
  setAppFocused(focused: boolean): void {
    this.appFocused = focused;
    if (!focused) {
      this.deps.pool.setFocusedAgent(null, null);
      this.cancelWatchdog();
      // Persist all buffered chunks and pending writes, including streams, before a potentially long absence.
      this.flushAllLiveTimelines();
      for (const host of this.hosts.values()) void this.flushHostWrites(host, { includeLive: true }).catch(() => undefined);
      return;
    }
    this.reportFocusedAgent();
    void this.refreshOnForeground().catch(() => undefined);
    this.syncWatchdog();
  }

  /**
   * Background turn_completed events may be lost. On resume, refresh snapshots for running sessions,
   * sessions awaiting permission and the open session, then fetch its missing timeline entries.
   * Throttle to two seconds and skip offline or syncing hosts since reconnect and sync already refresh.
   */
  async refreshOnForeground(): Promise<void> {
    if (this.stopped) return;
    const now = this.now();
    if (now - this.foregroundRefreshAt < FOREGROUND_REFRESH_MIN_INTERVAL_MS) return;
    this.foregroundRefreshAt = now;
    for (const [serverId, host] of [...this.hosts]) {
      if (this.hosts.get(serverId) !== host) continue;
      const snapshot = this.deps.pool.getSnapshot().hosts.find((entry) => entry.serverId === serverId);
      if (!snapshot || snapshot.phase !== 'online') continue;
      if (this.hostSyncs.get(serverId)?.running) continue;
      const state = useApp.getState();
      const targets = new Set<string>();
      for (const conversation of Object.values(state.conversations)) {
        if (conversation.hostId !== serverId) continue;
        if (conversation.status === 'running' || conversation.status === 'permission') targets.add(conversation.id);
      }
      const activeId = state.activeId;
      if (activeId && state.conversations[activeId]?.hostId === serverId) targets.add(activeId);
      if (targets.size === 0) continue;
      for (const conversationId of targets) await this.refreshAgentSnapshot(serverId, host, conversationId);
      if (activeId && targets.has(activeId)) this.refetchOpenTimeline(serverId, host, activeId);
    }
  }

  /** Refresh one agent independently. Later events or foreground refreshes can retry failures. */
  private async refreshAgentSnapshot(serverId: string, host: HostSync, conversationId: string): Promise<void> {
    const agent = host.agents.get(conversationId);
    if (!agent || this.hosts.get(serverId) !== host) return;
    try {
      const result = await host.api.agents.ref(agent).refresh();
      if (result?.agent && this.hosts.get(serverId) === host) this.applyAgentSnapshot(serverId, host, result.agent);
    } catch {
      // Let the next event, watchdog or foreground refresh correct status.
    }
  }

  private async syncPool(snapshot: ConnectionPoolSnapshot): Promise<void> {
    if (this.stopped) return;
    const liveIds = new Set(snapshot.hosts.map((host) => host.serverId));
    const knownIds = new Set([
      ...this.hosts.keys(),
      ...useApp.getState().hosts.map((host) => host.id),
    ]);
    for (const serverId of knownIds) {
      if (!liveIds.has(serverId)) await this.cleanupRemovedHost(serverId);
    }
    await Promise.all(snapshot.hosts.map((host) => this.syncHost(host)));
  }

  private cleanupRemovedHost(serverId: string): Promise<void> {
    const existing = this.hostCleanupPromises.get(serverId);
    if (existing) return existing;
    const host = this.hosts.get(serverId);
    const cleanup = (async () => {
      if (host) {
        // Flush the host before removal and timer cancellation eliminate future flushes.
        this.flushAllLiveTimelines();
        await this.flushHostWrites(host);
        for (const [key, entry] of this.timelineLru) {
          if (entry.host === host) {
            this.timelineLru.delete(key);
            this.hydratedCursors.delete(entry.conversationId);
          }
        }
        for (const conversation of Object.values(useApp.getState().conversations)) {
          if (conversation.hostId === serverId) this.hydratedCursors.delete(conversation.id);
        }
        for (const unsubscribe of host.subscriptions.values()) unsubscribe();
        await host.api.dispose().catch(() => undefined);
        if (this.hosts.get(serverId) === host) this.hosts.delete(serverId);
      }
      if (this.deps.pool.getSnapshot().hosts.some((entry) => entry.serverId === serverId)) return;
      for (const [conversationId, conversation] of this.pendingArchiveConversations) {
        if (conversation.hostId === serverId) this.pendingArchiveConversations.delete(conversationId);
      }
      this.pendingPreferences.delete(`workspace:${serverId}`);
      this.pendingPreferences.delete(`workspace-used:${serverId}`);
      this.pendingPreferences.delete(`config:${serverId}`);
      useApp.getState().removeHost(serverId);
      await this.cache?.removeHost(serverId);
    })().finally(() => {
      if (this.hostCleanupPromises.get(serverId) === cleanup) this.hostCleanupPromises.delete(serverId);
    });
    this.hostCleanupPromises.set(serverId, cleanup);
    return cleanup;
  }

  /** Dirty/resync loop prevents concurrent pool transitions from being dropped behind an old promise. */
  private syncHost(snapshot: HostConnectionSnapshot): Promise<void> {
    let request = this.hostSyncs.get(snapshot.serverId);
    if (!request) {
      request = { snapshot, dirty: false, running: null };
      this.hostSyncs.set(snapshot.serverId, request);
    }
    request.snapshot = snapshot;
    request.dirty = true;
    if (request.running) return request.running;
    request.running = (async () => {
      while (request!.dirty && !this.stopped) {
        request!.dirty = false;
        await this.syncHostInternal(request!.snapshot);
        const latest = this.deps.pool.getSnapshot().hosts.find((entry) => entry.serverId === snapshot.serverId);
        if (latest && latest !== request!.snapshot) {
          request!.snapshot = latest;
          request!.dirty = true;
        }
      }
    })().finally(() => {
      if (this.hostSyncs.get(snapshot.serverId) !== request) return;
      request!.running = null;
      if (!request!.dirty) this.hostSyncs.delete(snapshot.serverId);
      else void this.syncHost(request!.snapshot);
    });
    return request.running;
  }

  private async syncHostInternal(hostSnapshot: HostConnectionSnapshot): Promise<void> {
    const client = this.deps.pool.getClient(hostSnapshot.serverId);
    if (!client || hostSnapshot.phase !== 'online') {
      const existingHost = this.hosts.get(hostSnapshot.serverId);
      if (existingHost) {
        existingHost.reconnectPending ||= existingHost.lastDirectoryGeneration !== null;
        existingHost.lastDirectoryGeneration = null;
        existingHost.profileRequest = undefined;
      }
      const state = useApp.getState();
      const currentHost = state.hosts.find((entry) => entry.id === hostSnapshot.serverId);
      if (currentHost) {
        const updated = { ...currentHost, name: hostSnapshot.displayName, relay: hostSnapshot.relay, online: false };
        if (updated.name !== currentHost.name || updated.relay !== currentHost.relay || currentHost.online) {
          state.renameHost(hostSnapshot.serverId, hostSnapshot.displayName);
          state.setHostOnline(hostSnapshot.serverId, false);
          await this.cache?.putHost(updated);
        }
      } else {
        state.setHostOnline(hostSnapshot.serverId, false);
      }
      return;
    }
    useApp.getState().setHostOnline(hostSnapshot.serverId, true);
    let host = this.hosts.get(hostSnapshot.serverId);
    if (!host) {
      host = {
        api: (this.deps.createApi ?? createMobileApi)(client),
        client,
        subscriptions: new Map(),
        cursors: this.hydratedCursorsFor(hostSnapshot.serverId),
        workspaces: [],
        agents: new Map(),
        providers: useApp.getState().providersByHost[hostSnapshot.serverId] ?? [],
        directoryAgentDeltas: new Map(),
        directoryWorkspaceDeltas: new Map(),
        directoryPromise: null,
        directoryReady: false,
        lastDirectoryGeneration: null,
        reconnectPending: false,
        activeTurns: new Map(),
        sendControllers: new Map(),
        timelineRefetches: new Map(),
        pendingWrites: new Map(),
        persistTimer: null,
        persistPromise: Promise.resolve(),
      };
      this.hosts.set(hostSnapshot.serverId, host);
    } else {
      host.client = client;
    }

    // Names from server_info affect the host list even when the directory stays unchanged.
    // Apply them before returning early for subsequent updates in the same generation.
    const named = useApp.getState().hosts.find((entry) => entry.id === hostSnapshot.serverId);
    if (named && named.name !== hostSnapshot.displayName) {
      useApp.getState().renameHost(hostSnapshot.serverId, hostSnapshot.displayName);
      await this.cache?.putHost({ ...named, name: hostSnapshot.displayName });
    }
    if (host.lastDirectoryGeneration === hostSnapshot.generation) return;
    this.syncProfiles(hostSnapshot.serverId, host);
    const reconnecting = host.reconnectPending
      || (host.lastDirectoryGeneration !== null && host.lastDirectoryGeneration !== hostSnapshot.generation);
    try {
      const directoryPromise = this.loadDirectory(host);
      void host.api.providers.snapshot({}).then((snapshot) => {
        if (this.hosts.get(hostSnapshot.serverId) === host) this.onProviderSnapshot(host, snapshot);
      }).catch(() => undefined);
      const feed = this.reconcileDirectoryDeltas(host, await directoryPromise);
      const mappedWorkspaces = feed.workspaces.map((workspace) => mapWorkspace(hostSnapshot.serverId, workspace));
      const workspaceIds = new Set(mappedWorkspaces.map((workspace) => workspace.id));
      const visibleAgents = feed.agents.filter((agent) => agent.workspaceId && workspaceIds.has(agent.workspaceId) && isVisibleAgent(agent, agent.workspaceId) && !this.pendingArchiveConversations.has(agent.id));
      host.workspaces = feed.workspaces;
      host.agents = new Map(visibleAgents.map((agent) => [agent.id, agent]));
      const providers = host.providers;
      const currentConversations = useApp.getState().conversations;
      const conversations = visibleAgents.map((agent) => {
        const previous = currentConversations[agent.id];
        const conversation = mapAgentConversation(
          hostSnapshot.serverId,
          agent.workspaceId ?? '',
          agent,
          providers.find((entry) => entry.id === agent.provider),
          previous?.items ?? [],
        );
        if (previous?.localDraftId) conversation.localDraftId = previous.localDraftId;
        if (conversation.status === 'running' && this.isStaleRunning(agent.id, agent)) conversation.status = 'idle';
        return conversation;
      });
      const displayHost = mapHost(
        hostSnapshot.serverId,
        hostSnapshot.displayName,
        hostSnapshot.relay,
        true,
        mappedWorkspaces[0]?.path,
      );
      useApp.getState().replaceHostData(displayHost, mappedWorkspaces, providers, conversations);
      // Directory snapshots can also switch running sessions to idle. Finalize their streams here.
      for (const conversation of conversations) {
        const previous = currentConversations[conversation.id];
        if (previous && conversation.status === 'idle'
          && (previous.status === 'running' || previous.status === 'permission')) {
          this.reconcileIdle(conversation.id);
        }
      }
      await this.persistDirectory(displayHost, mappedWorkspaces, providers, conversations);
      await this.pruneMissingConversations(hostSnapshot.serverId, conversations);
      host.lastDirectoryGeneration = hostSnapshot.generation;
      host.reconnectPending = false;
      this.releaseMissingAgentTimelineSubscriptions(host);
      const activeId = useApp.getState().activeId;
      if (activeId) void this.activateCurrentConversationTimeline(activeId);
      if (reconnecting && activeId && conversations.some((conversation) => conversation.id === activeId)) {
        this.refetchOpenTimeline(hostSnapshot.serverId, host, activeId);
      }
    } catch {
      host.lastDirectoryGeneration = null;
      useApp.getState().setHostOnline(hostSnapshot.serverId, false);
    }
  }

  /**
   * Remove missing remote sessions, timelines and cursors to prevent deleted or archived sessions returning on startup.
   * Keep local drafts and sessions within the four-second undo window.
   */
  private async pruneMissingConversations(serverId: string, conversations: Conversation[]): Promise<void> {
    if (!this.cache) return;
    const keep = new Set(conversations.map((conversation) => conversation.id));
    for (const conversation of Object.values(useApp.getState().conversations)) {
      if (conversation.hostId !== serverId) continue;
      if (conversation.creationKey || conversation.id.startsWith('draft-') || conversation.localDraftId) keep.add(conversation.id);
    }
    for (const id of this.pendingArchiveConversations.keys()) keep.add(id);
    await this.cache.pruneConversations(serverId, [...keep]).catch(() => undefined);
  }

  private async loadDirectory(host: HostSync): Promise<DirectoryFeed> {
    if (host.directoryPromise) return host.directoryPromise;
    host.directoryPromise = (async () => {
      if (!host.directoryReady) {
        if (!host.subscriptions.has('directory:workspaces')) {
          host.subscriptions.set('directory:workspaces', host.api.workspaces.subscribe((update) => this.onWorkspaceUpdate(host, update)));
        }
        if (!host.subscriptions.has('directory:agents')) {
          host.subscriptions.set('directory:agents', host.api.agents.subscribe((update) => this.onAgentUpdate(host, update)));
        }
        if (!host.subscriptions.has('directory:providers')) {
          host.subscriptions.set('directory:providers', host.api.providers.subscribe((snapshot) => this.onProviderSnapshot(host, snapshot)));
        }
        const [workspacePage, agentPage] = await Promise.all([
          host.api.workspaces.list({ includeBackground: false, page: { limit: 200 }, subscribe: {} }),
          host.api.agents.list({ scope: 'active', includeBackground: false, page: { limit: 200 }, subscribe: {} }),
        ]);
        host.directoryReady = true;
        return {
          workspaces: await collectWorkspacePages(host.api, workspacePage),
          agents: await collectAgentPages(host.api, agentPage),
        };
      }
      const [workspaces, agents] = await Promise.all([listAllWorkspaces(host.api), listAllAgents(host.api)]);
      return { workspaces, agents };
    })();
    try {
      return await host.directoryPromise;
    } finally {
      host.directoryPromise = null;
    }
  }

  private reconcileDirectoryDeltas(host: HostSync, feed: DirectoryFeed): DirectoryFeed {
    const workspaces = new Map(feed.workspaces.map((workspace) => [workspace.id, workspace]));
    for (const [id, workspace] of host.directoryWorkspaceDeltas) {
      if (workspace) workspaces.set(id, workspace);
      else workspaces.delete(id);
    }
    host.directoryWorkspaceDeltas.clear();
    const agents = new Map(feed.agents.map((agent) => [agent.id, agent]));
    for (const [id, agent] of host.directoryAgentDeltas) {
      if (agent) agents.set(id, agent);
      else agents.delete(id);
    }
    host.directoryAgentDeltas.clear();
    return { workspaces: [...workspaces.values()], agents: [...agents.values()] };
  }

  private hydratedCursorsFor(serverId: string): Map<string, CachedCursor> {
    const conversations = useApp.getState().conversations;
    const cursors = new Map<string, CachedCursor>();
    for (const [conversationId, cursor] of this.hydratedCursors) {
      if (conversations[conversationId]?.hostId === serverId) cursors.set(conversationId, cursor);
    }
    return cursors;
  }

  private releaseMissingAgentTimelineSubscriptions(host: HostSync): void {
    for (const entry of [...this.timelineLru.values()]) {
      if (entry.host === host && !host.agents.has(entry.conversationId)) this.releaseTimeline(host, entry.conversationId);
    }
  }

  private activateCurrentConversationTimeline(conversationId: string): void {
    const conversation = useApp.getState().conversations[conversationId];
    if (!conversation) return;
    const host = this.hosts.get(conversation.hostId);
    const snapshot = this.deps.pool.getSnapshot().hosts.find((entry) => entry.serverId === conversation.hostId);
    const agent = host?.agents.get(conversationId);
    if (!host || !snapshot || snapshot.phase !== 'online' || !agent) return;
    this.activateTimeline(conversation.hostId, host, agent);
  }

  private activateTimeline(serverId: string, host: HostSync, agent: PaseoAgent | undefined): void {
    if (!agent) return;
    // Unsubscribe from the outgoing queue when leaving the session.
    if (agent.id === useApp.getState().activeId) this.subscribeQueue(host, agent.id);
    const lruKey = `${serverId}:${agent.id}`;
    const subscriptionKey = `timeline:${agent.id}`;
    if (!host.subscriptions.has(subscriptionKey)) {
      const subscription = host.api.agents.ref(agent).timeline.subscribe((event: PaseoAgentTimelineEvent) => this.onTimelineEvent(serverId, host, agent.id, event));
      host.subscriptions.set(subscriptionKey, () => { void subscription.release(); });
      void subscription.ready.catch(() => undefined);
      this.refetchOpenTimeline(serverId, host, agent.id);
    }
    this.timelineLru.delete(lruKey);
    this.timelineLru.set(lruKey, { host, conversationId: agent.id });
    this.enforceTimelineLimit();
  }

  private enforceTimelineLimit(): void {
    while (this.timelineLru.size > MAX_TIMELINE_SUBSCRIPTIONS) {
      const candidate = [...this.timelineLru.entries()].find(([, entry]) => {
        if (entry.conversationId === useApp.getState().activeId) return false;
        return ![...this.hosts.values()].some((host) => host.sendControllers.has(entry.conversationId));
      });
      if (!candidate) return;
      this.releaseTimeline(candidate[1].host, candidate[1].conversationId);
    }
  }

  private releaseTimeline(host: HostSync, conversationId: string, flush = true): void {
    this.releaseQueue(conversationId);
    this.loadingOlder.delete(conversationId);
    // Flush to retain buffered text or discard it before deletion to avoid restoring a removed session.
    if (flush) this.flushLiveTimeline(conversationId);
    else this.discardLiveTimeline(conversationId);
    const lruKey = `${this.hostIdFor(host)}:${conversationId}`;
    this.timelineLru.delete(lruKey);
    const subscriptionKey = `timeline:${conversationId}`;
    const unsubscribe = host.subscriptions.get(subscriptionKey);
    if (!unsubscribe) return;
    host.subscriptions.delete(subscriptionKey);
    unsubscribe();
    if (flush) void this.flushConversationWrites(host, conversationId).catch(() => undefined);
  }

  private refetchOpenTimeline(
    serverId: string, host: HostSync, conversationId: string, forceTail = false, requiredSeq?: number,
  ): void {
    if (host.timelineRefetches.has(conversationId)) return;
    const agent = host.agents.get(conversationId);
    if (!agent) return;
    this.flushLiveTimeline(conversationId);
    const handle = host.api.agents.ref(agent);
    const buffered: PaseoAgentTimelineEvent[] = [];
    this.timelineEventBuffers.set(conversationId, buffered);
    let applied = false;
    const operation = (async () => {
      await this.hydrateConversationTimeline(conversationId);
      const pages = await this.fetchTimeline(handle, host.cursors.get(conversationId), forceTail, requiredSeq);
      if (this.stopped || this.hosts.get(serverId) !== host || !host.agents.has(conversationId)) return;
      const current = this.conversation(conversationId);
      if (current) this.applyTimelinePages(host, current, pages);
      const refreshed = pages.at(-1)?.page.agent;
      if (refreshed) this.applyAgentSnapshot(serverId, host, refreshed);
      applied = true;
      useApp.getState().setTimelineError(conversationId, false);
    })().catch(() => {
      if (!this.stopped) useApp.getState().setTimelineError(conversationId, true);
    }).finally(() => {
      if (host.timelineRefetches.get(conversationId) === operation) host.timelineRefetches.delete(conversationId);
      if (this.timelineEventBuffers.get(conversationId) !== buffered) return;
      this.timelineEventBuffers.delete(conversationId);
      if (this.stopped || this.hosts.get(serverId) !== host || !host.agents.has(conversationId)) return;
      // Release the lock before replay so a restore received in flight gets another pass.
      this.replayTimelineEvents(serverId, host, conversationId, buffered, !applied || requiredSeq !== undefined);
    });
    host.timelineRefetches.set(conversationId, operation);
  }

  /**
   * Load only metadata on startup. On open, display the latest cached SQLite page,
   * record LRU access and fetch changes via after.
   */
  private async hydrateConversationTimeline(conversationId: string): Promise<void> {
    const cache = this.cache;
    if (!cache) return;
    this.flushLiveTimeline(conversationId);
    // Await an in-flight warmup read to avoid duplicate SQLite work.
    const prefetch = this.timelinePrefetches.get(conversationId);
    await prefetch;
    const conversation = this.conversation(conversationId);
    const host = conversation && this.hosts.get(conversation.hostId);
    const alreadyLoaded = host && host.cursors.has(conversationId) && !this.hydratedCursors.has(conversationId);
    if (!conversation || alreadyLoaded || conversation.items.some((item) => item.seqRange) || (prefetch && conversation.items.length)) {
      if (conversation) this.reconcileCursorWithCache(conversationId, conversation.items);
      void cache.touchTimeline(conversationId).catch(() => undefined);
      return;
    }
    const cached = await cache.readTimeline(conversationId).catch(() => [] as TimelineItem[]);
    if (cached.length) {
      const current = this.conversation(conversationId);
      if (current) {
        const items = mergeTimelineItems(hydrateCachedImageUris(cached), current.items, 'tail');
        if (items !== current.items) useApp.getState().replaceTimeline(conversationId, items);
      }
    }
    this.reconcileCursorWithCache(conversationId, cached);
    void cache.touchTimeline(conversationId).catch(() => undefined);
  }

  /**
   * The 300-item limit and LRU eviction can leave SQLite cursors pointing to deleted rows.
   * Correct minSeq from retained rows and set hasOlder when advancing it.
   * Rebuild from the tail for empty results, missing v2 seqRange or an epoch mismatch.
   */
  private reconcileCursorWithCache(conversationId: string, cached: TimelineItem[]): void {
    const host = this.hosts.get(this.conversation(conversationId)?.hostId ?? '');
    const cursor = this.hydratedCursors.get(conversationId);
    if (!cursor) return;
    const ranged = cached.flatMap((item) => item.seqRange && item.kind !== 'turn_end' ? [item.seqRange] : []);
    const usable = ranged.length > 0 && ranged.every((range) => range.epoch === cursor.epoch);
    if (!usable) {
      host?.cursors.delete(conversationId);
      this.hydratedCursors.delete(conversationId);
      void this.cache?.deleteCursor(conversationId).catch(() => undefined);
      return;
    }
    const next = reconcileCursor(cursor, Math.min(...ranged.map((range) => range.start)), false);
    if (next === cursor) return;
    host?.cursors.set(conversationId, next);
    this.hydratedCursors.set(conversationId, next);
  }

  /** Advance a request-local cursor, publishing only after the catch-up succeeds. */
  private async fetchTimeline(
    handle: ReturnType<PaseoApi['agents']['ref']>,
    cursor: CachedCursor | undefined,
    forceTail: boolean,
    requiredSeq?: number,
  ): Promise<{ page: Awaited<ReturnType<typeof handle.timeline.refetch>>; direction: 'tail' | 'after' }[]> {
    const tail = async (reset = false) => [{
      page: { ...await handle.timeline.refetch({ direction: 'tail', limit: TIMELINE_TAIL_LIMIT, projection: 'projected' }), ...(reset ? { reset } : {}) },
      direction: 'tail' as const,
    }];
    if (!cursor || forceTail) return tail(forceTail);
    const pages: { page: Awaited<ReturnType<typeof handle.timeline.refetch>>; direction: 'after' }[] = [];
    let previous = cursor;
    for (let i = 0; i <= TIMELINE_CATCH_UP_PAGES; i++) {
      const page = await handle.timeline.refetch({
        direction: 'after', cursor: { epoch: previous.epoch, seq: previous.maxSeq },
        limit: TIMELINE_CATCH_UP_LIMIT, projection: 'projected',
      });
      if (page.reset || page.gap || page.staleCursor || page.epoch !== previous.epoch) return tail(true);
      const next = timelinePageCursor(previous, page, 'after');
      if (next.maxSeq === previous.maxSeq && !page.retirements?.length) {
        // An empty delta is valid only when its window still agrees with the cursor.
        const end = page.window.nextSeq === undefined ? page.window.maxSeq : page.window.nextSeq - 1;
        if (page.hasNewer || end !== previous.maxSeq) return tail(true);
      }
      pages.push({ page, direction: 'after' });
      if (!next.hasNewer) {
        if (requiredSeq !== undefined && next.maxSeq < requiredSeq) return tail(true);
        return pages;
      }
      previous = next;
    }
    return tail(true);
  }

  private replayTimelineEvents(
    serverId: string, host: HostSync, agentId: string, events: PaseoAgentTimelineEvent[], recoveringGap: boolean,
  ): void {
    // Reorder seq-bearing chunks within each continuous batch, not across lifecycle events.
    let batch: PaseoAgentTimelineEvent[] = [];
    const flush = () => {
      batch.sort((left, right) => timelineEventRange(left)!.start - timelineEventRange(right)!.start);
      for (const event of batch) this.onTimelineEvent(serverId, host, agentId, event, recoveringGap);
      batch = [];
    };
    let epoch: string | undefined;
    for (const event of events) {
      if (event.event.type === 'timeline') {
        const range = timelineEventRange(event);
        if (!range) continue;
        if (epoch !== range.epoch) flush();
        epoch = range.epoch;
        batch.push(event);
      } else {
        flush();
        this.onTimelineEvent(serverId, host, agentId, event, recoveringGap);
      }
    }
    flush();
  }

  private onTimelineEvent(
    serverId: string, host: HostSync, agentId: string, event: PaseoAgentTimelineEvent, replay = false,
  ): void {
    if (!this.timelineEventBuffers.has(agentId) && this.hydratedCursors.has(agentId)) {
      this.refetchOpenTimeline(serverId, host, agentId);
    }
    const buffered = this.timelineEventBuffers.get(agentId);
    if (event.event.type === 'timeline') {
      const range = timelineEventRange(event);
      const cursor = host.cursors.get(agentId);
      if (!range || (cursor?.epoch === range.epoch && !cursor.empty && range.end <= cursor.maxSeq)) return;
      const epochChanged = cursor !== undefined && cursor.epoch !== range.epoch;
      const gap = !cursor || cursor.empty ? range.start > 1 : range.start !== cursor.maxSeq + 1;
      if (!buffered && (epochChanged || gap)) {
        if (!replay) {
          this.refetchOpenTimeline(serverId, host, agentId, epochChanged, range.start - 1);
          this.timelineEventBuffers.get(agentId)?.push(event);
        } else {
          // An incomplete response never authorizes skipping missing sequence numbers.
          useApp.getState().setTimelineError(agentId, true);
        }
        return;
      }
    }
    this.noteTimelineActivity(agentId);
    if (buffered) {
      buffered.push(event);
      return;
    }
    if (event.event.type !== 'timeline') this.flushLiveTimeline(agentId);
    if (event.event.type === 'subscription_restored') {
      this.refetchOpenTimeline(serverId, host, agentId);
      void this.refreshAgentSnapshot(serverId, host, agentId);
      return;
    }
    if (event.event.type === 'replacement') {
      this.loadingOlder.delete(agentId);
      this.refetchOpenTimeline(serverId, host, agentId, true);
      return;
    }
    if (event.event.type === 'rewind') {
      const rewind = event.event;
      this.loadingOlder.delete(agentId);
      const cursor = host.cursors.get(agentId);
      if (cursor?.epoch !== rewind.epoch) {
        this.refetchOpenTimeline(serverId, host, agentId, true);
        return;
      }
      const conversation = this.conversation(agentId);
      if (!conversation) return;
      const items = retireTimelineItems(conversation.items, [rewind], rewind.epoch);
      // The rewind covers any missing numbers inside its retired interval, but nothing before it.
      const advance = rewind.seq > cursor.maxSeq && rewind.retireFromSeq <= cursor.maxSeq + 1;
      const next = advance ? { ...cursor, maxSeq: rewind.seq, empty: undefined } : cursor;
      if (advance) host.cursors.set(agentId, next);
      if (items !== conversation.items || advance) {
        if (items !== conversation.items) useApp.getState().replaceTimeline(agentId, items);
        this.queueTimelineWrite(host, agentId, [], next, items, { ...conversation, items });
        void this.flushConversationWrites(host, agentId).catch(() => undefined);
      }
      if (rewind.seq > cursor.maxSeq) this.refetchOpenTimeline(serverId, host, agentId);
      return;
    }
    if (event.event.type === 'error') return;
    // Process events for known sessions even before directory updates arrive to preserve turn endings.
    const conversation = useApp.getState().conversations[agentId];
    if (!conversation) return;

    const stream = event as Extract<PaseoAgentTimelineEvent, { timestamp: string }>;
    const streamEvent = stream.event;
    // Usage currently arrives via turn_completed. Also accept future usage_updated events.
    const maybeUsage = streamEvent as { type: string; usage?: ProtocolUsage };
    if (maybeUsage.type === 'usage_updated' && maybeUsage.usage) {
      this.setConversationUsage(agentId, maybeUsage.usage);
      return;
    }
    switch (streamEvent.type) {
      case 'turn_started':
        if (streamEvent.turnId && this.finishedTurns.get(agentId)?.id === streamEvent.turnId) return;
        host.activeTurns.set(agentId, { id: streamEvent.turnId, startedAt: this.timestamp(stream.timestamp) });
        useApp.getState().setStatus(agentId, 'running');
        return;
      case 'turn_completed':
        if (streamEvent.usage) this.setConversationUsage(agentId, streamEvent.usage);
        this.finishTurn(agentId, host, 'completed', this.timestamp(stream.timestamp), streamEvent.turnId, stream.timestamp);
        return;
      case 'turn_failed':
        this.finishTurn(agentId, host, 'failed', this.timestamp(stream.timestamp), streamEvent.turnId, stream.timestamp);
        this.applyTimelineItems(agentId, [{
          kind: 'assistant',
          id: `turn-error:${streamEvent.turnId ?? `${agentId}:${this.timestamp(stream.timestamp)}`}`,
          ...(streamEvent.turnId ? { turnId: streamEvent.turnId } : {}),
          createdAt: this.timestamp(stream.timestamp),
          text: streamEvent.error,
          error: true,
        }]);
        return;
      case 'turn_canceled':
        this.finishTurn(agentId, host, 'canceled', this.timestamp(stream.timestamp), streamEvent.turnId, stream.timestamp);
        return;
      case 'permission_requested': {
        const createdAt = this.timestamp(stream.timestamp);
        const previous = conversation.items.find((item) => item.id === `permission:${streamEvent.request.id}`);
        if (previous?.kind === 'permission' && previous.status !== 'pending') return;
        const agent = host.agents.get(agentId);
        if (agent && !agent.pendingPermissions.some((request) => request.id === streamEvent.request.id)) {
          host.agents.set(agentId, { ...agent, pendingPermissions: [...agent.pendingPermissions, streamEvent.request] });
        }
        const item = mapPermissionItem(streamEvent.request, previous?.createdAt ?? createdAt);
        this.applyTimelineItems(agentId, [item]);
        useApp.getState().setStatus(agentId, 'permission');
        return;
      }
      case 'permission_resolved': {
        const item = conversation.items.find((entry) => entry.id === `permission:${streamEvent.requestId}`);
        if (item?.kind === 'permission') this.patchItem(agentId, item.id, { status: streamEvent.resolution.behavior === 'allow' ? 'allowed' : 'denied' });
        this.consumePendingPermission(host, agentId, streamEvent.requestId);
        useApp.getState().setStatus(agentId, host.agents.get(agentId)?.pendingPermissions.length ? 'permission' : 'running');
        return;
      }
      case 'attention_required':
        useApp.getState().setStatus(agentId, streamEvent.reason === 'permission' ? 'permission' : 'idle');
        return;
      case 'thread_started':
        return;
      case 'timeline': {
        const range = timelineEventRange(event);
        if (!range) return;
        const { epoch, start: seq, end: seqEnd } = range;
        const previous = host.cursors.get(agentId);
        const cursor = { epoch, minSeq: previous && !previous.empty ? previous.minSeq : seq, maxSeq: seqEnd,
          hasOlder: previous?.hasOlder ?? false, hasNewer: false };
        host.cursors.set(agentId, cursor);
        this.hydratedCursors.delete(agentId);
        const mapped = mapTimelineItem(streamEvent.item, stream.timestamp, epoch, seq, {
          live: true, seqEnd, provider: streamEvent.provider,
          ...(streamEvent.turnId ? { turnId: streamEvent.turnId } : {}),
        });
        const turnEnd: TimelineItem[] = streamEvent.turnMetrics !== undefined && streamEvent.turnId
          ? [{ kind: 'turn_end', id: `turn-end:${streamEvent.turnId}`, turnId: streamEvent.turnId,
            seqRange: { epoch, start: seqEnd, end: seqEnd }, createdAt: this.timestamp(stream.timestamp), status: 'completed' }]
          : [];
        if (mapped || turnEnd.length) this.bufferLiveItems(agentId, mapped ? [mapped, ...turnEnd] : turnEnd);
        else this.queueCurrentConversation(host, agentId);
        return;
      }
    }
  }

  private applyAgentSnapshot(serverId: string, host: HostSync, agent: PaseoAgent): void {
    if (this.pendingArchiveConversations.has(agent.id)) return;
    // Ignore out-of-order agent deltas to prevent status rollback.
    const previousAgent = host.agents.get(agent.id);
    if (previousAgent && isOlderSnapshot(agent, previousAgent)) return;
    this.flushLiveTimeline(agent.id);
    const workspaceId = agent.workspaceId;
    if (!workspaceId || !isVisibleAgent(agent, workspaceId)) {
      this.removeAgent(host, agent.id);
      return;
    }
    host.agents.set(agent.id, agent);
    const existing = useApp.getState().conversations[agent.id];
    const next = mapAgentConversation(
      serverId,
      workspaceId,
      agent,
      host.providers.find((provider) => provider.id === agent.provider),
      existing?.items ?? [],
    );
    if (existing?.localDraftId) next.localDraftId = existing.localDraftId;
    if (next.status === 'running' && this.isStaleRunning(agent.id, agent)) next.status = 'idle';
    if (next.status !== 'idle' && agent.activeTurn) {
      const startedAt = Date.parse(agent.activeTurn.startedAt ?? '');
      const active = host.activeTurns.get(agent.id);
      if (Number.isFinite(startedAt) && (!active || snapshotTime(agent) >= active.startedAt)) {
        host.activeTurns.set(agent.id, { id: agent.activeTurn.turnId, startedAt });
      }
    }
    // Clear recovered errors explicitly during merge to dismiss stale banners.
    const merged: Conversation = { ...existing, ...next, items: next.items };
    if (!next.agentError) delete merged.agentError;
    useApp.getState().upsertConversation(merged);
    // Finalize streams on idle from either events or snapshots.
    if (existing && next.status === 'idle'
      && (existing.status === 'running' || existing.status === 'permission')) {
      this.reconcileIdle(agent.id);
    }
    if (host.lastDirectoryGeneration !== null) {
      const cursor = host.cursors.get(agent.id);
      const current = this.conversation(agent.id);
      if (cursor && current) {
        this.queueTimelineWrite(host, agent.id, changedItems(existing?.items ?? [], current.items), cursor, undefined, current);
      } else this.queueCurrentConversation(host, agent.id);
    }
  }

  private onAgentUpdate(host: HostSync, update: import('@getpaseo/client').PaseoAgentUpdate): void {
    if (update.kind === 'remove') {
      host.directoryAgentDeltas.set(update.agentId, null);
      this.removeAgent(host, update.agentId);
      return;
    }
    host.directoryAgentDeltas.set(update.agent.id, update.agent);
    this.applyAgentSnapshot(this.hostIdFor(host), host, update.agent);
  }

  private onWorkspaceUpdate(host: HostSync, update: import('@getpaseo/client').PaseoWorkspaceUpdate): void {
    if (update.kind === 'remove') {
      host.directoryWorkspaceDeltas.set(update.id, null);
      host.workspaces = host.workspaces.filter((workspace) => workspace.id !== update.id);
    } else {
      host.directoryWorkspaceDeltas.set(update.workspace.id, update.workspace);
      host.workspaces = [...host.workspaces.filter((workspace) => workspace.id !== update.workspace.id), update.workspace];
    }
    const hostId = this.hostIdFor(host);
    const mapped = host.workspaces.map((workspace) => mapWorkspace(hostId, workspace));
    const state = useApp.getState();
    state.replaceHostData(
      state.hosts.find((entry) => entry.id === hostId) ?? mapHost(hostId, hostId, '', true),
      mapped,
      host.providers,
      Object.values(state.conversations).filter((conversation) => conversation.hostId === hostId),
    );
    // Persist only the changed workspace.
    if (update.kind !== 'remove') {
      void this.cache?.putWorkspace(mapWorkspace(hostId, update.workspace)).catch(() => undefined);
    }
    if (update.kind === 'remove') {
      if (state.workspaceByHost[hostId] === update.id) {
        const fallback = useApp.getState().workspaceByHost[hostId] ?? '';
        void this.persistPreference(`workspace:${hostId}`, fallback).catch(() => undefined);
      }
      void this.cache?.removeWorkspace(update.id).catch(() => undefined);
      for (const agent of host.agents.values()) {
        if (agent.workspaceId === update.id) {
          host.directoryAgentDeltas.set(agent.id, null);
          this.removeAgent(host, agent.id);
        }
      }
    }
  }

  private onProviderSnapshot(
    host: HostSync,
    snapshot: Parameters<Parameters<PaseoApi['providers']['subscribe']>[0]>[0],
  ): void {
    host.providers = mapProviders(snapshot);
    const hostId = this.hostIdFor(host);
    const state = useApp.getState();
    state.setProviders(hostId, host.providers);
    const currentHost = state.hosts.find((entry) => entry.id === hostId);
    const workspaces = state.workspaces.filter((workspace) => workspace.hostId === hostId);
    const conversations = Object.values(state.conversations)
      .filter((conversation) => conversation.hostId === hostId)
      .map((existing) => {
        const agent = host.agents.get(existing.id);
        if (!agent) return existing;
        const updated = mapAgentConversation(hostId, agent.workspaceId ?? existing.workspaceId, agent,
          host.providers.find((provider) => provider.id === agent.provider), existing.items);
        if (existing.localDraftId) updated.localDraftId = existing.localDraftId;
        return updated;
      });
    if (currentHost) state.replaceHostData(currentHost, workspaces, host.providers, conversations);
    if (currentHost) void this.persistDirectory(currentHost, workspaces, host.providers, conversations).catch(() => undefined);
    else void this.cache?.putProviders(hostId, host.providers).catch(() => undefined);
  }

  private consumePendingPermission(host: HostSync, conversationId: string, requestId: string): void {
    const agent = host.agents.get(conversationId);
    if (!agent) return;
    const updated = {
      ...agent,
      pendingPermissions: agent.pendingPermissions.filter((request) => request.id !== requestId),
    };
    host.agents.set(conversationId, updated);
    this.applyAgentSnapshot(this.hostIdFor(host), host, updated);
  }

  private removeAgent(host: HostSync, agentId: string): void {
    host.agents.delete(agentId);
    this.releaseTimeline(host, agentId, false);
    useApp.getState().removeConversation(agentId);
    host.cursors.delete(agentId);
    this.hydratedCursors.delete(agentId);
    this.lastTimelineEventAt.delete(agentId);
    this.finishedTurns.delete(agentId);
    host.activeTurns.delete(agentId);
    if (this.watchdogAgentId === agentId) this.cancelWatchdog();
    void this.cache?.removeConversation(agentId).catch(() => undefined);
  }

  private applyTimelinePages(
    host: HostSync,
    conversation: Conversation,
    pages: readonly { page: TimelinePage; direction: 'tail' | 'before' | 'after' }[],
  ): void {
    const id = conversation.id;
    let items = conversation.items;
    let cursor = host.cursors.get(id);
    let rebuildCache = false;
    for (const { page, direction } of pages) {
      const merged = mergeTimelinePage(items, cursor, page, direction);
      items = merged.replace ? mergePendingLocalItems(items, merged.items) : merged.items;
      cursor = merged.cursor;
      if (merged.replace || page.retirements?.length) this.loadingOlder.delete(id);
      rebuildCache ||= merged.rebuilt;
    }
    if (!cursor) return;
    items = hydrateCachedImageUris(items);
    // Publish readiness even if the initial page was empty or matched the cache exactly.
    if (!this.hasLoadedTimeline(id) && items === conversation.items) items = items.slice();
    host.cursors.set(id, cursor);
    this.hydratedCursors.delete(id);
    useApp.getState().replaceTimeline(id, items);
    this.consumeDeliveredQueue(id, items);
    this.queueTimelineWrite(host, id, changedItems(conversation.items, items), cursor,
      rebuildCache ? items : undefined, { ...conversation, items });
  }

  /** Buffer live chunks for a single merge per frame. */
  private bufferLiveItems(conversationId: string, incoming: TimelineItem[]): void {
    if (incoming.length === 0) return;
    let buffer = this.liveTimelines.get(conversationId);
    if (!buffer) {
      buffer = { items: [], cancel: null };
      this.liveTimelines.set(conversationId, buffer);
    }
    buffer.items.push(...incoming);
    if (buffer.cancel) return;
    const scheduled = buffer;
    const cancel = (this.deps.scheduleFlush ?? scheduleLiveFlush)(() => this.flushLiveTimeline(conversationId));
    // Synchronous test schedulers may already have flushed. Skip registering cancellation then.
    if (this.liveTimelines.get(conversationId) === scheduled) scheduled.cancel = cancel;
  }

  /**
   * Merge all buffered live chunks for this session into the store at once.
   * Flush before every timeline access to preserve the order of immediate writes.
   */
  private flushLiveTimeline(conversationId: string): void {
    const buffer = this.liveTimelines.get(conversationId);
    if (!buffer) return;
    this.liveTimelines.delete(conversationId);
    buffer.cancel?.();
    buffer.cancel = null;
    const items = buffer.items;
    buffer.items = [];
    if (items.length === 0) return;
    const conversation = useApp.getState().conversations[conversationId];
    // Discard buffered data for removed sessions or agents to avoid reviving them.
    if (!conversation) return;
    const host = this.hosts.get(conversation.hostId);
    this.applyTimelineItems(conversationId, items, host, host?.cursors.get(conversationId), { live: true });
  }

  /** Discard buffers and cancel timers on session or host removal. */
  private discardLiveTimeline(conversationId: string): void {
    const buffer = this.liveTimelines.get(conversationId);
    if (!buffer) return;
    this.liveTimelines.delete(conversationId);
    buffer.cancel?.();
    buffer.cancel = null;
    buffer.items = [];
  }

  private flushAllLiveTimelines(): void {
    for (const conversationId of [...this.liveTimelines.keys()]) this.flushLiveTimeline(conversationId);
  }

  private applyTimelineItems(
    conversationId: string,
    incoming: TimelineItem[],
    host?: HostSync,
    cursor?: CachedCursor,
    options: { live?: boolean } = {},
  ): void {
    // Flush before writing. Detaching the buffer first prevents reentrancy.
    this.flushLiveTimeline(conversationId);
    const conversation = useApp.getState().conversations[conversationId];
    if (!conversation || incoming.length === 0) return;
    const next = mergeTimelineItems(conversation.items, hydrateCachedImageUris(incoming), 'after', options);
    if (incoming.some((item) => item.kind === 'user')) this.consumeDeliveredQueue(conversationId, next);
    if (next.length === conversation.items.length && next.every((item, index) => item === conversation.items[index])) {
      if (host && cursor) this.queueTimelineWrite(host, conversationId, [], cursor, undefined, conversation);
      return;
    }
    useApp.getState().replaceTimeline(conversationId, next);
    const changed = changedItems(conversation.items, next);
    if (host && cursor) this.queueTimelineWrite(host, conversationId, changed, cursor, undefined, { ...conversation, items: next });
    else {
      const hostSync = this.hosts.get(conversation.hostId);
      const currentCursor = hostSync?.cursors.get(conversationId);
      if (hostSync && currentCursor) this.queueTimelineWrite(hostSync, conversationId, changed, currentCursor, undefined, { ...conversation, items: next });
    }
  }

  /** Insert at a given timeline position, currently before the next turn's user message. */
  private insertTimelineItems(conversationId: string, at: number, incoming: TimelineItem[]): void {
    this.flushLiveTimeline(conversationId);
    const conversation = useApp.getState().conversations[conversationId];
    if (!conversation || incoming.length === 0) return;
    const bounded = Math.max(0, Math.min(at, conversation.items.length));
    const items = [
      ...conversation.items.slice(0, bounded),
      ...incoming,
      ...conversation.items.slice(bounded),
    ];
    useApp.getState().replaceTimeline(conversationId, items);
    const host = this.hosts.get(conversation.hostId);
    const cursor = host?.cursors.get(conversationId);
    if (host && cursor) {
      this.queueTimelineWrite(host, conversationId, changedItems(conversation.items, items), cursor, items, {
        ...conversation,
        items,
      });
    }
  }

  private patchItem(conversationId: string, itemId: string, patch: Partial<TimelineItem>): void {
    this.flushLiveTimeline(conversationId);
    const conversation = useApp.getState().conversations[conversationId];
    const item = conversation?.items.find((entry) => entry.id === itemId);
    if (!conversation || !item) return;
    const updated = { ...item, ...patch } as TimelineItem;
    this.applyTimelineItems(conversationId, [updated]);
  }

  private patchOptimisticAttachment(conversationId: string, messageId: string, attachmentId: string, update: Partial<Attachment>): void {
    const conversation = useApp.getState().conversations[conversationId];
    const user = conversation?.items.find((item) => item.id === messageId);
    if (!conversation || user?.kind !== 'user') return;
    const attachments = (user.attachments ?? []).map((attachment) => attachment.id === attachmentId ? { ...attachment, ...update } : attachment);
    this.patchItem(conversationId, messageId, { attachments } as Partial<UserItem>);
  }

  private patchAttachmentUri(conversationId: string, attachmentId: string, uploadedId: string | undefined, uri: string): void {
    this.flushLiveTimeline(conversationId);
    const conversation = useApp.getState().conversations[conversationId];
    if (!conversation) return;
    const updatedItems: TimelineItem[] = [];
    for (const item of conversation.items) {
      if (item.kind !== 'user' || !item.attachments?.length) continue;
      let changed = false;
      const attachments = item.attachments.map((attachment) => {
        const matches = attachment.id === attachmentId || (uploadedId !== undefined && attachment.uploaded?.id === uploadedId);
        if (!matches || attachment.uri === uri) return attachment;
        changed = true;
        return { ...attachment, uri };
      });
      if (changed) updatedItems.push({ ...item, attachments });
    }
    if (updatedItems.length) this.applyTimelineItems(conversationId, updatedItems);
  }

  private finishTurn(
    conversationId: string,
    host: HostSync | undefined,
    status: 'completed' | 'canceled' | 'failed',
    endedAt: number,
    turnId?: string,
    timestamp?: string,
  ): void {
    this.flushLiveTimeline(conversationId);
    const active = host?.activeTurns.get(conversationId);
    const snapshot = host?.agents.get(conversationId);
    const id = turnId ?? active?.id ?? snapshot?.activeTurn?.turnId;
    const startedAt = active?.startedAt ?? (snapshot?.activeTurn?.startedAt ? Date.parse(snapshot.activeTurn.startedAt) : undefined);
    const durationMs = timestamp && startedAt !== undefined && Number.isFinite(startedAt)
      ? Math.max(0, endedAt - startedAt) : undefined;
    const currentId = active?.id ?? snapshot?.activeTurn?.turnId;
    if (id && this.finishedTurns.get(conversationId)?.id === id) return;
    const staleCompletion = Boolean(id && currentId && id !== currentId);
    if (!staleCompletion) {
      const serverTime = timestamp ? Date.parse(timestamp) : snapshot ? snapshotTime(snapshot) : undefined;
      this.finishedTurns.set(conversationId, { id, serverTime });
      this.reconcileIdle(conversationId, endedAt);
    }
    const conversation = this.conversation(conversationId);
    if (conversation) {
      const items = conversation.items;
      const lastInTurn = id && staleCompletion ? items.findLastIndex((item) => 'turnId' in item && item.turnId === id) : -1;
      const at = lastInTurn >= 0 ? lastInTurn + 1 : items.length - trailingUserCount(items, id);
      const existing = items.find((item) => item.kind === 'turn_end' && id && item.turnId === id)
        ?? items.slice(0, at).findLast((item) => !(item.kind === 'assistant' && item.error));
      if (existing?.kind === 'turn_end' && (!id || !existing.turnId || existing.turnId === id)) {
        if (status !== 'completed' || id && !existing.turnId) {
          this.patchItem(conversationId, existing.id, { status, ...(id ? { turnId: id } : {}) });
        }
      } else if (!staleCompletion || lastInTurn >= 0) {
        const anchor = items[at - 1]?.seqRange;
        const endItem: TimelineItem = {
          kind: 'turn_end', id: `turn-end:${id ?? `${conversationId}:${endedAt}`}`,
          ...(id ? { turnId: id } : {}),
          ...(anchor ? { seqRange: { epoch: anchor.epoch, start: anchor.end, end: anchor.end } } : {}),
          createdAt: endedAt, status,
          ...(durationMs !== undefined ? { durationMs } : {}),
        };
        if (at < items.length) this.insertTimelineItems(conversationId, at, [endItem]);
        else this.applyTimelineItems(conversationId, [endItem]);
      }
    }
    this.syncWatchdog();
    if (host) void this.flushConversationWrites(host, conversationId).catch(() => undefined);
  }

  /**
   * On idle, finalize and cache pending reasoning and assistant streams.
   * Only events and projected pages add turn_end rows to avoid duplicates.
   */
  private reconcileIdle(conversationId: string, endedAt = this.now()): boolean {
    this.flushLiveTimeline(conversationId);
    const conversation = this.conversation(conversationId);
    if (!conversation) return false;
    const host = this.hosts.get(conversation.hostId);
    host?.activeTurns.delete(conversationId);
    const finalized = conversation.items.map((item) => {
      if (item.kind === 'thinking' && !item.done) {
        return { ...item, done: true, durationMs: Math.max(0, endedAt - item.createdAt) };
      }
      if (item.kind === 'assistant' && item.streaming) return { ...item, streaming: false };
      // Finish compaction even when completion events were lost to stop stale spinners.
      if (isCompactionItem(item) && item.status === 'running') return finishCompactionItem(item);
      return item;
    });
    const changed = finalized.some((item, index) => item !== conversation.items[index]);
    if (changed) {
      useApp.getState().replaceTimeline(conversationId, finalized);
      const cursor = host?.cursors.get(conversationId);
      if (host && cursor) {
        this.queueTimelineWrite(host, conversationId, changedItems(conversation.items, finalized), cursor, undefined, {
          ...conversation,
          items: finalized,
        });
      }
    }
    useApp.getState().setStatus(conversationId, 'idle');
    return changed;
  }

  /** Run the watchdog only for the open running session in the foreground. */
  private syncWatchdog(): void {
    const state = useApp.getState();
    const activeId = state.activeId;
    const running = !!activeId && state.conversations[activeId]?.status === 'running';
    if (!this.appFocused || !activeId || !running) {
      this.cancelWatchdog();
      return;
    }
    if (this.watchdogAgentId === activeId) return;
    this.armWatchdog(activeId);
  }

  /** Record the last event per session and reset the timer only for the watched session. */
  private noteTimelineActivity(conversationId: string): void {
    this.lastTimelineEventAt.set(conversationId, this.now());
    if (this.watchdogAgentId === conversationId) this.armWatchdog(conversationId);
  }

  private armWatchdog(conversationId: string): void {
    this.cancelWatchdog();
    this.watchdogAgentId = conversationId;
    let synchronous = true;
    const cancel = (this.deps.scheduleTask ?? scheduleTaskLater)(
      () => this.fireWatchdog(conversationId, !synchronous),
      WATCHDOG_IDLE_MS,
    );
    synchronous = false;
    // Skip cancellation registration when a synchronous scheduler already ran the task.
    if (this.watchdogAgentId === conversationId) this.watchdogCancel = cancel;
  }

  private cancelWatchdog(): void {
    this.watchdogCancel?.();
    this.watchdogCancel = null;
    this.watchdogAgentId = null;
  }

  /** On timeout, fetch a snapshot if the session is still running and silent. */
  private fireWatchdog(conversationId: string, canRearm: boolean): void {
    this.watchdogCancel = null;
    this.watchdogAgentId = null;
    const state = useApp.getState();
    const conversation = state.conversations[conversationId];
    if (this.stopped || !this.appFocused || state.activeId !== conversationId || conversation?.status !== 'running') return;
    const last = this.lastTimelineEventAt.get(conversationId);
    if (last !== undefined && this.now() - last < WATCHDOG_IDLE_MS) {
      // An event arrived. Start a fresh 30-second window.
      if (canRearm) this.armWatchdog(conversationId);
      return;
    }
    this.lastTimelineEventAt.set(conversationId, this.now());
    const host = this.hosts.get(conversation.hostId);
    if (host) void this.refreshAgentSnapshot(conversation.hostId, host, conversationId);
    if (canRearm) this.armWatchdog(conversationId);
  }

  private persistDirectory(host: ReturnType<typeof mapHost>, workspaces: ReturnType<typeof mapWorkspace>[], providers: Provider[], conversations: Conversation[]): Promise<void> {
    return this.cache?.putDirectorySnapshot(host, workspaces, providers, conversations) ?? Promise.resolve();
  }

  private queueTimelineWrite(
    host: HostSync,
    conversationId: string,
    changed: TimelineItem[],
    cursor: CachedCursor,
    snapshot: TimelineItem[] | undefined,
    conversation: Conversation | undefined,
  ): void {
    if (!conversation) return;
    const existing = host.pendingWrites.get(conversationId);
    const write: PendingTimelineWrite = existing ?? { cursor, changes: new Map(), conversation };
    write.cursor = cursor;
    write.conversation = conversation;
    if (snapshot) {
      write.snapshot = snapshot;
      write.changes.clear();
    } else if (!write.snapshot) {
      for (const item of changed) write.changes.set(item.id, item);
    } else {
      // The store has already merged the page in its correct direction.
      write.snapshot = conversation.items;
    }
    host.pendingWrites.set(conversationId, write);
    if (host.persistTimer) return;
    host.persistTimer = setTimeout(() => {
      host.persistTimer = null;
      // Timed writes skip streaming sessions via flushHostWrites.
      void this.flushHostWrites(host, { includeLive: false }).catch(() => undefined);
    }, TIMELINE_PERSIST_DELAY_MS);
  }

  /**
   * Timed flushes with includeLive disabled skip streaming sessions and their intermediate cursors.
   * Otherwise persisted maxSeq could pass unsaved items and prevent recovery on restart.
   */
  private flushHostWrites(host: HostSync, options: { includeLive: boolean } = { includeLive: true }): Promise<void> {
    return this.serializePersistence(host, async () => {
      if (host.persistTimer) {
        clearTimeout(host.persistTimer);
        host.persistTimer = null;
      }
      const pending = [...host.pendingWrites.entries()]
        .filter(([conversationId]) => options.includeLive || !this.isStreaming(conversationId));
      // Remove only drained entries and keep skipped sessions for the next explicit write.
      for (const [conversationId, write] of pending) {
        if (host.pendingWrites.get(conversationId) === write) host.pendingWrites.delete(conversationId);
      }
      await Promise.all(pending.map(([conversationId, write]) => this.persistTimelineWrite(conversationId, write)));
    });
  }

  private async flushConversationWrites(host: HostSync, conversationId: string): Promise<void> {
    await this.flushHostWrites(host, { includeLive: true });
    const write = host.pendingWrites.get(conversationId);
    if (!write) return;
    host.pendingWrites.delete(conversationId);
    await this.serializePersistence(host, () => this.persistTimelineWrite(conversationId, write));
  }

  private async persistTimelineWrite(conversationId: string, write: PendingTimelineWrite): Promise<void> {
    const cache = this.cache;
    if (!cache) return;
    if (write.snapshot) await cache.putTimelineSnapshot(conversationId, write.snapshot, write.cursor);
    else {
      const changes = [...write.changes.values()];
      if (changes.some(needsCacheAnchor)) await cache.putTimelineChanges(conversationId, changes, write.cursor, false, write.conversation.items);
      else await cache.putTimelineChanges(conversationId, changes, write.cursor);
    }
    await cache.putConversation(write.conversation);
  }

  private serializePersistence(host: HostSync, operation: () => Promise<void>): Promise<void> {
    const operationPromise = host.persistPromise.then(operation, operation);
    host.persistPromise = operationPromise.catch(() => undefined);
    return operationPromise;
  }

  private queueCurrentConversation(host: HostSync, conversationId: string): void {
    const conversation = this.conversation(conversationId);
    const cursor = host.cursors.get(conversationId);
    if (conversation && cursor) this.queueTimelineWrite(host, conversationId, [], cursor, undefined, conversation);
    else if (conversation) void this.cache?.putConversation(conversation).catch(() => undefined);
  }

  private conversation(id: string): Conversation | undefined {
    return useApp.getState().conversations[id];
  }

  /** Skip active streams on timed writes so cursors never advance past unsaved items. */
  private isStreaming(conversationId: string): boolean {
    return hasStreamingItems(useApp.getState().conversations[conversationId]?.items ?? []);
  }

  private currentStatus(host: HostSync, conversationId: string, fallback: Conversation['status'] = 'idle'): Conversation['status'] {
    const agent = host.agents.get(conversationId);
    if (agent?.pendingPermissions.length) return 'permission';
    // Ignore running snapshots in host.agents superseded by local finalization.
    if (agent?.status === 'running' && !this.isStaleRunning(conversationId, agent)) return 'running';
    const conversation = this.conversation(conversationId);
    return conversation?.status === 'permission' ? 'permission' : fallback;
  }

  private isStaleRunning(conversationId: string, agent: PaseoAgent): boolean {
    const finished = this.finishedTurns.get(conversationId);
    if (agent.activeTurn === null) return true;
    if (agent.activeTurn) {
      const id = agent.activeTurn.turnId;
      return id === finished?.id || this.conversation(conversationId)?.items.some((item) => item.kind === 'turn_end' && item.turnId === id) === true;
    }
    // Older daemons omit activeTurn. Compare only timestamps from the same server.
    return finished?.serverTime !== undefined && snapshotTime(agent) <= finished.serverTime;
  }

  private hostIdFor(host: HostSync): string {
    for (const [serverId, candidate] of this.hosts) if (candidate === host) return serverId;
    return '';
  }

  private now(): number {
    return this.deps.now?.() ?? Date.now();
  }

  private uuid(): string {
    return this.deps.uuid?.() ?? globalThis.crypto.randomUUID();
  }

  private timestamp(value: string): number {
    return Date.parse(value) || this.now();
  }
}

function needsCacheAnchor(item: TimelineItem): boolean {
  return !item.seqRange || item.kind === 'turn_end';
}

function timelineEventRange(event: PaseoAgentTimelineEvent) {
  if (!('timestamp' in event) || !('epoch' in event) || typeof event.epoch !== 'string') return undefined;
  const start = 'seqStart' in event ? event.seqStart : 'seq' in event ? event.seq : undefined;
  if (typeof start !== 'number') return undefined;
  const end = 'seqEnd' in event && typeof event.seqEnd === 'number' ? event.seqEnd : start;
  return { epoch: event.epoch, start, end };
}

/** Mirror protocol usage or return undefined to hide empty data. */
function mapUsage(usage: ProtocolUsage): AgentUsage | undefined {
  const next: AgentUsage = {
    ...(typeof usage.inputTokens === 'number' ? { inputTokens: usage.inputTokens } : {}),
    ...(typeof usage.cachedInputTokens === 'number' ? { cachedInputTokens: usage.cachedInputTokens } : {}),
    ...(typeof usage.outputTokens === 'number' ? { outputTokens: usage.outputTokens } : {}),
    ...(typeof usage.totalCostUsd === 'number' ? { totalCostUsd: usage.totalCostUsd } : {}),
    ...(typeof usage.contextWindowMaxTokens === 'number' ? { contextWindowMaxTokens: usage.contextWindowMaxTokens } : {}),
    ...(typeof usage.contextWindowUsedTokens === 'number' ? { contextWindowUsedTokens: usage.contextWindowUsedTokens } : {}),
  };
  return Object.keys(next).length ? next : undefined;
}

function sameUsage(left: AgentUsage | undefined, right: AgentUsage | undefined): boolean {
  if (left === right) return true;
  if (!left || !right) return false;
  return left.inputTokens === right.inputTokens
    && left.cachedInputTokens === right.cachedInputTokens
    && left.outputTokens === right.outputTokens
    && left.totalCostUsd === right.totalCostUsd
    && left.contextWindowMaxTokens === right.contextWindowMaxTokens
    && left.contextWindowUsedTokens === right.contextWindowUsedTokens;
}

/** Mirror only quota fields needed by the UI. */
function mapProviderQuota(provider: {
  providerId: string;
  displayName: string;
  status: 'available' | 'unavailable' | 'error';
  planLabel?: string | null;
  windows: readonly {
    id: string;
    label: string;
    shortLabel?: string;
    usedPct?: number | null;
    remainingPct?: number | null;
    resetsAt?: string | null;
    tone?: 'default' | 'ok' | 'warning' | 'danger';
  }[];
  error?: string | null;
}): ProviderQuota {
  return {
    providerId: provider.providerId,
    displayName: provider.displayName,
    status: provider.status,
    ...(provider.planLabel ? { planLabel: provider.planLabel } : {}),
    windows: provider.windows.map((window) => ({
      id: window.id,
      label: window.label,
      ...(window.shortLabel ? { shortLabel: window.shortLabel } : {}),
      ...(typeof window.usedPct === 'number' ? { usedPct: window.usedPct } : {}),
      ...(typeof window.remainingPct === 'number' ? { remainingPct: window.remainingPct } : {}),
      ...(window.resetsAt ? { resetsAt: window.resetsAt } : {}),
      ...(window.tone ? { tone: window.tone } : {}),
    })),
    ...(provider.error !== undefined ? { error: provider.error } : {}),
  };
}

/** Whether the host supports the server queue introduced in 0.18.2. */
function supportsAgentMessageQueue(client: MobileDaemonClient): boolean {
  return client.getLastServerInfoMessage()?.features?.agentMessageQueue === true;
}

/** User message IDs already on the timeline. Hide duplicate dispatching entries. */
function deliveredMessageIds(items: readonly TimelineItem[]): Set<string> {
  const ids = new Set<string>();
  for (const item of items) {
    if (item.kind !== 'user' || (!item.seqRange && item.sendStatus !== 'sent')) continue;
    ids.add(item.id);
    if (item.messageId) ids.add(item.messageId);
    if (item.clientMessageId) ids.add(item.clientMessageId);
  }
  return ids;
}

/** Mirror queued messages with uploaded attachments ready for editing. */
function mapQueuedMessage(item: PaseoAgentQueueItem): QueuedMessage {
  return {
    id: item.id,
    text: item.text,
    attachments: queuedAttachments(item),
    state: item.state === 'dispatching' ? 'dispatching' : 'queued',
    editable: item.sender.kind === 'user',
  };
}

function queuedAttachments(item: PaseoAgentQueueItem): Attachment[] {
  return (item.attachments ?? []).flatMap((attachment) => {
    if (attachment.type !== 'uploaded_file') return [];
    return [{
      id: attachment.id,
      kind: attachment.role === 'image' ? 'image' as const : 'file' as const,
      name: attachment.fileName,
      mimeType: attachment.mimeType,
      size: attachment.size,
      uploadStatus: 'uploaded' as const,
      progress: 1,
      uploaded: {
        id: attachment.id,
        fileName: attachment.fileName,
        mimeType: attachment.mimeType,
        size: attachment.size,
        path: attachment.path,
      },
    }];
  });
}

function changedItems(previous: TimelineItem[], next: TimelineItem[]): TimelineItem[] {
  const previousById = new Map(previous.map((item) => [item.id, item]));
  return next.filter((item) => previousById.get(item.id) !== item);
}

/** Count consecutive trailing user messages after an interrupt starts a new turn. */
function trailingUserCount(items: readonly TimelineItem[], endedTurnId?: string): number {
  let count = 0;
  for (let index = items.length - 1; index >= 0; index -= 1) {
    const item = items[index]!;
    if (item.kind !== 'user' || item.continuesTimelineTurn || (endedTurnId && item.turnId === endedTurnId)) break;
    count += 1;
  }
  return count;
}

/** Detect active assistant streams or unfinished reasoning. */
export function hasStreamingItems(items: readonly TimelineItem[]): boolean {
  return items.some((item) =>
    (item.kind === 'assistant' && item.streaming === true) || (item.kind === 'thinking' && !item.done));
}

/** Batch live chunks per frame (~16 ms) and return a cancellation function. */
function scheduleLiveFlush(callback: () => void): () => void {
  const timer = setTimeout(callback, LIVE_FLUSH_DELAY_MS);
  return () => clearTimeout(timer);
}

/** Default deferred scheduler for startup warmup. */
function scheduleTaskLater(callback: () => void, delayMs: number): () => void {
  const timer = setTimeout(callback, delayMs);
  return () => clearTimeout(timer);
}

function mergePendingLocalItems(previous: TimelineItem[], remote: TimelineItem[]): TimelineItem[] {
  // Keep local-only sends, and merge attachment metadata when a response confirms them.
  const pending = previous.filter((item) => item.kind === 'user' && !item.seqRange && item.sendStatus !== undefined);
  return pending.length ? mergeTimelineItems(remote, pending, 'tail') : remote;
}

async function collectWorkspacePages(api: PaseoApi, first: Awaited<ReturnType<PaseoApi['workspaces']['list']>>): Promise<PaseoWorkspace[]> {
  const entries = [...first.entries];
  let cursor = first.pageInfo.nextCursor;
  while (cursor && first.pageInfo.hasMore) {
    const page = await api.workspaces.list({ includeBackground: false, page: { limit: 200, cursor } });
    entries.push(...page.entries);
    cursor = page.pageInfo.nextCursor;
    if (!page.pageInfo.hasMore) break;
  }
  return entries;
}

async function collectAgentPages(api: PaseoApi, first: Awaited<ReturnType<PaseoApi['agents']['list']>>): Promise<PaseoAgent[]> {
  const entries = first.entries.map((entry) => entry.agent);
  let cursor = first.pageInfo.nextCursor;
  while (cursor && first.pageInfo.hasMore) {
    const page = await api.agents.list({ scope: 'active', includeBackground: false, page: { limit: 200, cursor } });
    entries.push(...page.entries.map((entry) => entry.agent));
    cursor = page.pageInfo.nextCursor;
    if (!page.pageInfo.hasMore) break;
  }
  return entries;
}

async function listAllWorkspaces(api: PaseoApi): Promise<PaseoWorkspace[]> {
  const first = await api.workspaces.list({ includeBackground: false, page: { limit: 200 } });
  return collectWorkspacePages(api, first);
}

async function listAllAgents(api: PaseoApi): Promise<PaseoAgent[]> {
  const first = await api.agents.list({ scope: 'active', includeBackground: false, page: { limit: 200 } });
  return collectAgentPages(api, first);
}

/** Convert approval decisions to protocol responses, omitting absent fields. */
function permissionResponsePayload(decision: PermissionDecision) {
  const selected = decision.actionId ? { selectedActionId: decision.actionId } : {};
  if (decision.behavior === 'allow') {
    return {
      behavior: 'allow' as const,
      ...selected,
      ...(decision.answers && Object.keys(decision.answers).length ? { updatedInput: { answers: decision.answers } } : {}),
    };
  }
  return { behavior: 'deny' as const, interrupt: false, ...selected };
}

function snapshotTime(agent: PaseoAgent): number {
  return Date.parse(agent.updatedAt) || 0;
}

function isOlderSnapshot(next: PaseoAgent, previous: PaseoAgent): boolean {
  const nextAt = Date.parse(next.updatedAt);
  const previousAt = Date.parse(previous.updatedAt);
  return Number.isFinite(nextAt) && Number.isFinite(previousAt) && nextAt < previousAt;
}

function isAgentConfig(value: unknown): value is AgentConfig {
  if (!value || typeof value !== 'object') return false;
  const config = value as Record<string, unknown>;
  return typeof config.provider === 'string' && typeof config.modelId === 'string' && typeof config.thinkingId === 'string' && typeof config.modeId === 'string';
}

/** Map internal codes to persistable failure reasons without translated text. */
const SEND_ERROR_CODES: Record<string, SendErrorCode> = {
  conversation_not_found: 'conversation_not_found',
  host_offline: 'host_offline',
  send_already_in_progress: 'send_already_in_progress',
  attachment_upload_canceled: 'attachment_upload_canceled',
  workspace_not_found: 'workspace_missing',
  provider_model_unavailable: 'provider_unavailable',
  agent_create_missing_snapshot: 'agent_create_failed',
};

function sendErrorCode(error: unknown): SendErrorCode {
  const message = error instanceof Error ? error.message : undefined;
  return (message && SEND_ERROR_CODES[message]) || 'send_failed';
}

function isQuotaDisplay(value: unknown): value is QuotaDisplay {
  return value === 'used' || value === 'remaining';
}

function isSendBehavior(value: unknown): value is SendBehavior {
  return value === 'queue' || value === 'steer' || value === 'interrupt';
}

function isTheme(value: unknown): value is 'system' | 'light' | 'dark' {
  return value === 'system' || value === 'light' || value === 'dark';
}

function nonEmpty(value: string | undefined): value is string {
  return value !== undefined && value.length > 0;
}

function throwIfAborted(signal: AbortSignal): void {
  if (!signal.aborted) return;
  throw signal.reason instanceof Error ? signal.reason : new Error('attachment_upload_canceled');
}

function hydrateCachedImageUris(items: TimelineItem[]): TimelineItem[] {
  let anyChanged = false;
  const next = items.map((item) => {
    if (item.kind !== 'user' || !item.attachments?.length) return item;
    let itemChanged = false;
    const attachments = item.attachments.map((attachment) => {
      if (attachment.kind !== 'image' || attachment.uri || !attachment.uploaded?.id) return attachment;
      const cached = findCachedImageUri(attachment.uploaded.id, attachment.mimeType, attachment.name);
      if (!cached) return attachment;
      itemChanged = true;
      return { ...attachment, uri: cached };
    });
    if (!itemChanged) return item;
    anyChanged = true;
    return { ...item, attachments };
  });
  return anyChanged ? next : items;
}

function splitRemotePath(remotePath: string): { dir: string; base: string } {
  const idx = Math.max(remotePath.lastIndexOf('/'), remotePath.lastIndexOf('\\'));
  if (idx < 0) return { dir: '', base: remotePath };
  return { dir: remotePath.slice(0, idx) || '/', base: remotePath.slice(idx + 1) };
}

export const paseoDataRuntime = new PaseoDataRuntime({ pool: connectionPool });
