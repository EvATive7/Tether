import type {
  PaseoAgent,
  PaseoAgentTimelineEvent,
  PaseoApi,
  PaseoWorkspace,
} from '@getpaseo/client';

import { TetherCache, type CachedCursor } from './cache';
import { mergeCursor, mergeTimelinePage } from './timeline-sync';
import {
  isVisibleAgent,
  mapAgentConversation,
  mapHost,
  mapPermissionItem,
  mapProviders,
  mapTimelineItem,
  mapWorkspace,
  mergeTimelineItems,
} from './mappers';
import type { ConnectionPoolSnapshot, HostConnectionSnapshot, PaseoConnectionPool } from './connection-pool';
import {
  cancelAgent,
  createMobileApi,
  updateAgentConfiguration,
  updateAgentName,
  type MobileDaemonClient,
} from './sdk';
import { uploadAttachment } from './attachment-upload';
import { openTetherCache } from './sqlite-cache';
import { connectionPool } from './runtime';
import { useApp } from '../store/app';
import type { AgentConfig, Attachment, Conversation, Provider, TimelineItem, UserItem } from '@/types';

const TIMELINE_PERSIST_DELAY_MS = 250;

type DirectoryFeed = {
  workspaces: PaseoWorkspace[];
  agents: PaseoAgent[];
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

type HostSync = {
  api: PaseoApi;
  client: MobileDaemonClient;
  subscriptions: Map<string, () => void>;
  cursors: Map<string, CachedCursor>;
  workspaces: PaseoWorkspace[];
  agents: Map<string, PaseoAgent>;
  providers: Provider[];
  directoryRevision: number;
  resyncRequested: boolean;
  directoryPromise: Promise<DirectoryFeed> | null;
  directoryReady: boolean;
  turnStartedAt: Map<string, number>;
  sendControllers: Map<string, ActiveSend>;
  pendingWrites: Map<string, PendingTimelineWrite>;
  persistTimer: ReturnType<typeof setTimeout> | null;
  persistPromise: Promise<void>;
};

type HostSyncRequest = { snapshot: HostConnectionSnapshot; dirty: boolean; running: Promise<void> | null };

export type DataRuntimeDependencies = {
  pool: Pick<PaseoConnectionPool, 'start' | 'getSnapshot' | 'getClient' | 'subscribe'>;
  openCache?: () => Promise<TetherCache>;
  createApi?: (client: MobileDaemonClient) => PaseoApi;
  uploadAttachment?: typeof uploadAttachment;
  now?: () => number;
  uuid?: () => string;
};

export class PaseoDataRuntime {
  private readonly deps: DataRuntimeDependencies;
  private cache: TetherCache | null = null;
  private readonly hosts = new Map<string, HostSync>();
  private readonly hostSyncs = new Map<string, HostSyncRequest>();
  private readonly hostCleanupPromises = new Map<string, Promise<void>>();
  private readonly pendingArchiveConversations = new Map<string, Conversation>();
  private readonly pendingPreferences = new Map<string, unknown>();
  private readonly loadingOlder = new Set<string>();
  private readonly permissionResponses = new Map<string, Promise<void>>();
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
    let conversation = useApp.getState().conversations[conversationId];
    if (!conversation) throw new Error('conversation_not_found');
    const client = this.deps.pool.getClient(conversation.hostId);
    const host = this.hosts.get(conversation.hostId);
    if (!client || !host) throw new Error('host_offline');
    if (host.sendControllers.has(conversationId)) throw new Error('send_already_in_progress');

    const controller = new AbortController();
    const send: ActiveSend = { controller, phase: 'reading', createdAgent: false };
    host.sendControllers.set(conversationId, send);
    const clientMessageId = suppliedMessageId ?? this.uuid();
    const optimistic: UserItem = {
      kind: 'user',
      id: clientMessageId,
      clientMessageId,
      createdAt: this.now(),
      text,
      sendStatus: 'sending',
      ...(attachments.length ? { attachments: attachments.map((attachment) => ({ ...attachment, uploadStatus: 'pending' as const, progress: 0 })) } : {}),
    };
    this.applyTimelineItems(conversationId, [optimistic]);
    useApp.getState().setStatus(conversationId, 'running');
    this.queueCurrentConversation(host, conversationId);

    const originalConversationId = conversationId;
    try {
      let handle = host.api.agents.ref(host.agents.get(conversationId) ?? conversationId);
      if (!host.agents.has(conversationId)) {
        const workspace = useApp.getState().workspaces.find((entry) => entry.id === conversation.workspaceId);
        if (!workspace) throw new Error('workspace_not_found');
        if (!conversation.config.provider || !conversation.config.modelId) throw new Error('provider_model_unavailable');
        handle = await host.api.agents.create({
          idempotencyKey: conversation.creationKey ?? conversationId,
          cwd: workspace.path,
          title: conversation.title,
          config: {
            provider: `${conversation.config.provider}/${conversation.config.modelId}`,
            ...(nonEmpty(conversation.config.modeId) ? { modeId: conversation.config.modeId } : {}),
            ...(nonEmpty(conversation.config.thinkingId) ? { thinkingOptionId: conversation.config.thinkingId } : {}),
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
          host.cursors.delete(oldId);
          await this.cache?.removeConversation(oldId);
          conversationId = createdAgent.id;
          host.sendControllers.delete(oldId);
          host.sendControllers.set(conversationId, send);
        } else {
          conversation = { ...conversation, creationKey: undefined };
          useApp.getState().upsertConversation(conversation);
        }
        host.agents.set(createdAgent.id, createdAgent);
        const connectedHost = this.deps.pool.getSnapshot().hosts.find((entry) => entry.serverId === conversation.hostId);
        if (connectedHost) {
          conversation = await this.syncConversation(
            connectedHost,
            host,
            createdAgent,
            useApp.getState().providersByHost[conversation.hostId] ?? [],
          );
          useApp.getState().upsertConversation(conversation);
        } else {
          this.subscribeAgent(conversation.hostId, host, createdAgent);
        }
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
        uploaded.push(result);
      }

      throwIfAborted(controller.signal);
      send.phase = 'sending';
      await handle.send(text, {
        messageId: clientMessageId,
        activeTurnBehavior: 'queue',
        ...(uploaded.length ? { attachments: uploaded } : {}),
      });
      const current = useApp.getState().conversations[conversationId];
      const userItem = current?.items.find((item) => item.id === clientMessageId);
      if (userItem?.kind === 'user') this.patchItem(conversationId, clientMessageId, { sendStatus: 'sent', sendError: undefined });
      this.queueCurrentConversation(host, conversationId);
    } catch (error) {
      const current = useApp.getState().conversations[conversationId];
      const failedItem = current?.items.find((item) => item.id === clientMessageId);
      if (failedItem?.kind === 'user') this.patchItem(conversationId, clientMessageId, { sendStatus: 'failed', sendError: error instanceof Error ? error.message : '发送失败' });
      if (current) {
        useApp.getState().setStatus(conversationId, this.currentStatus(host, conversationId));
        this.queueCurrentConversation(host, conversationId);
      }
      throw error;
    } finally {
      host.sendControllers.delete(originalConversationId);
      host.sendControllers.delete(conversationId);
    }
  }

  async retrySend(conversationId: string, itemId: string, onAttachmentUpdate?: (id: string, update: Partial<Attachment>) => void): Promise<void> {
    const conversation = useApp.getState().conversations[conversationId];
    const item = conversation?.items.find((entry) => entry.id === itemId);
    if (!conversation || item?.kind !== 'user' || item.sendStatus !== 'failed') throw new Error('message_not_retryable');
    await this.send(conversationId, item.text, item.attachments ?? [], onAttachmentUpdate, item.clientMessageId ?? item.id);
  }

  async cancel(conversationId: string): Promise<void> {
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
    await cancelAgent(client, conversationId);
    this.finishTurn(conversationId, host, 'canceled', this.now());
  }

  async persistWorkspace(hostId: string, workspaceId: string): Promise<void> {
    await this.persistPreference(`workspace:${hostId}`, workspaceId);
  }

  async persistConfig(hostId: string, config: AgentConfig): Promise<void> {
    await this.persistPreference(`config:${hostId}`, config);
  }

  async persistSettings(settings: { theme?: 'system' | 'light' | 'dark'; haptics?: boolean }): Promise<void> {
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
    if (host) this.releaseAgentSubscriptions(host, conversationId);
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
    const conversation = useApp.getState().conversations[conversationId];
    const host = conversation ? this.hosts.get(conversation.hostId) : undefined;
    const cursor = host?.cursors.get(conversationId);
    if (!conversation || !host || !cursor?.hasOlder) return;
    this.loadingOlder.add(conversationId);
    try {
      const result = await host.api.agents.ref(conversationId).timeline.refetch({
        direction: 'before',
        cursor: { epoch: cursor.epoch, seq: cursor.minSeq },
        limit: 80,
        projection: 'projected',
      });
      const merged = mergeTimelinePage(conversation.items, cursor, result, 'before');
      host.cursors.set(conversationId, merged.cursor);
      useApp.getState().replaceTimeline(conversationId, merged.items);
      const changed = changedItems(conversation.items, merged.items);
      this.queueTimelineWrite(host, conversationId, changed, merged.cursor, undefined, this.conversation(conversationId));
    } finally {
      this.loadingOlder.delete(conversationId);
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

  respondToPermission(conversationId: string, requestId: string, allowed: boolean): Promise<void> {
    const key = `${conversationId}:${requestId}`;
    const pending = this.permissionResponses.get(key);
    if (pending) return pending;

    const conversation = useApp.getState().conversations[conversationId];
    const host = conversation ? this.hosts.get(conversation.hostId) : undefined;
    if (!conversation || !host) return Promise.resolve();

    const request = (async () => {
      await host.api.agents.ref(conversationId).respondToPermission({
        requestId,
        response: allowed ? { behavior: 'allow' } : { behavior: 'deny', interrupt: false },
      });
      const item = useApp.getState().conversations[conversationId]?.items.find((entry) => entry.id === `permission:${requestId}`);
      if (item?.kind === 'permission') this.patchItem(conversationId, item.id, { status: allowed ? 'allowed' : 'denied' });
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

  async stop(): Promise<void> {
    this.stopped = true;
    this.unsubscribePool?.();
    this.unsubscribePool = null;
    this.unsubscribeApp?.();
    this.unsubscribeApp = null;
    await Promise.all([...this.hosts.values()].map((host) => this.flushHostWrites(host)));
    for (const host of this.hosts.values()) {
      for (const unsubscribe of host.subscriptions.values()) unsubscribe();
      await host.api.dispose().catch(() => undefined);
    }
    this.hosts.clear();
    this.hostSyncs.clear();
    this.started = false;
  }

  private async startInternal(): Promise<void> {
    this.cache = await (this.deps.openCache ?? openTetherCache)();
    const cached = await this.cache.hydrate();
    const preferences = { ...cached.preferences, ...Object.fromEntries(this.pendingPreferences) };
    const workspaceByHost = Object.fromEntries(
      Object.entries(preferences)
        .filter(([key, value]) => key.startsWith('workspace:') && typeof value === 'string')
        .map(([key, value]) => [key.slice('workspace:'.length), value]),
    ) as Record<string, string>;
    const cachedConfigByHost = Object.fromEntries(
      Object.entries(preferences)
        .filter(([key, value]) => key.startsWith('config:') && isAgentConfig(value))
        .map(([key, value]) => [key.slice('config:'.length), value]),
    ) as Record<string, AgentConfig>;
    const settings = {
      ...(isTheme(preferences['settings:theme']) ? { theme: preferences['settings:theme'] } : {}),
      ...(typeof preferences['settings:haptics'] === 'boolean' ? { haptics: preferences['settings:haptics'] } : {}),
    };
    useApp.getState().hydrate({ ...cached, workspaceByHost, cachedConfigByHost, settings });
    await Promise.all([...this.pendingPreferences].map(([key, value]) => this.cache?.putPreference(key, value).catch(() => undefined)));
    await this.deps.pool.start();
    this.unsubscribePool = this.deps.pool.subscribe(() => {
      void this.syncPool(this.deps.pool.getSnapshot());
    });
    this.unsubscribeApp = useApp.subscribe((state, previous) => {
      if (state.activeId !== previous.activeId && previous.activeId) {
        const conversation = previous.conversations[previous.activeId];
        const host = conversation ? this.hosts.get(conversation.hostId) : undefined;
        if (host) void this.flushConversationWrites(host, previous.activeId);
      }
    });
    await this.syncPool(this.deps.pool.getSnapshot());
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
        await this.flushHostWrites(host);
        for (const unsubscribe of host.subscriptions.values()) unsubscribe();
        await host.api.dispose().catch(() => undefined);
        if (this.hosts.get(serverId) === host) this.hosts.delete(serverId);
      }
      if (this.deps.pool.getSnapshot().hosts.some((entry) => entry.serverId === serverId)) return;
      for (const [conversationId, conversation] of this.pendingArchiveConversations) {
        if (conversation.hostId === serverId) this.pendingArchiveConversations.delete(conversationId);
      }
      this.pendingPreferences.delete(`workspace:${serverId}`);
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
        const host = this.hosts.get(snapshot.serverId);
        if (host?.resyncRequested) {
          host.resyncRequested = false;
          request!.dirty = true;
        }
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
        cursors: new Map(),
        workspaces: [],
        agents: new Map(),
        providers: [],
        directoryRevision: 0,
        resyncRequested: false,
        directoryPromise: null,
        directoryReady: false,
        turnStartedAt: new Map(),
        sendControllers: new Map(),
        pendingWrites: new Map(),
        persistTimer: null,
        persistPromise: Promise.resolve(),
      };
      this.hosts.set(hostSnapshot.serverId, host);
    } else {
      host.client = client;
    }

    try {
      const revisionBefore = host.directoryRevision;
      const [feed, providerSnapshot] = await Promise.all([
        this.loadDirectory(host),
        host.api.providers.snapshot({}),
      ]);
      const providers = mapProviders(providerSnapshot);
      host.workspaces = feed.workspaces;
      host.agents = new Map(feed.agents.map((agent) => [agent.id, agent]));
      host.providers = providers;
      const mappedWorkspaces = feed.workspaces.map((workspace) => mapWorkspace(hostSnapshot.serverId, workspace));
      const workspaceIds = new Set(mappedWorkspaces.map((workspace) => workspace.id));
      const visibleAgents = feed.agents.filter((agent) => agent.workspaceId && workspaceIds.has(agent.workspaceId) && isVisibleAgent(agent, agent.workspaceId) && !this.pendingArchiveConversations.has(agent.id));
      const conversations = await Promise.all(visibleAgents.map((agent) => this.syncConversation(hostSnapshot, host!, agent, providers)));
      const displayHost = mapHost(
        hostSnapshot.serverId,
        hostSnapshot.displayName,
        hostSnapshot.relay,
        true,
        mappedWorkspaces[0]?.path,
      );
      useApp.getState().replaceHostData(displayHost, mappedWorkspaces, providers, conversations.filter((conversation) => !this.pendingArchiveConversations.has(conversation.id)));
      await this.persistDirectory(displayHost, mappedWorkspaces, providers, conversations);
      for (const agent of visibleAgents) this.subscribeAgent(hostSnapshot.serverId, host, agent);
      for (const agentId of [...host.agents.keys()]) {
        if (!visibleAgents.some((entry) => entry.id === agentId)) this.releaseAgentSubscriptions(host, agentId);
      }
      if (revisionBefore !== host.directoryRevision) host.resyncRequested = true;
    } catch {
      useApp.getState().setHostOnline(hostSnapshot.serverId, false);
    }
  }

  private async loadDirectory(host: HostSync): Promise<DirectoryFeed> {
    if (host.directoryPromise) return host.directoryPromise;
    host.directoryPromise = (async () => {
      if (!host.directoryReady) {
        host.subscriptions.set('directory:workspaces', host.api.workspaces.subscribe((update) => this.onWorkspaceUpdate(host, update)));
        host.subscriptions.set('directory:agents', host.api.agents.subscribe((update) => this.onAgentUpdate(host, update)));
        host.subscriptions.set('directory:providers', host.api.providers.subscribe((snapshot) => this.onProviderSnapshot(host, snapshot)));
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
      const [workspaces, agents] = await Promise.all([
        listAllWorkspaces(host.api),
        listAllAgents(host.api),
      ]);
      return { workspaces, agents };
    })();
    try {
      return await host.directoryPromise;
    } finally {
      host.directoryPromise = null;
    }
  }

  private async syncConversation(
    hostSnapshot: HostConnectionSnapshot,
    host: HostSync,
    agent: PaseoAgent,
    providers: Provider[],
  ): Promise<Conversation> {
    const provider = providers.find((entry) => entry.id === agent.provider);
    this.subscribeAgent(hostSnapshot.serverId, host, agent);
    const result = await host.api.agents.ref(agent).timeline.refetch({ direction: 'tail', limit: 80, projection: 'projected', wholeTurns: true });
    const previous = useApp.getState().conversations[agent.id];
    const merged = mergeTimelinePage(previous?.items ?? [], host.cursors.get(agent.id), result, 'tail');
    const items = mergePendingLocalItems(previous?.items ?? [], merged.items);
    const cursor = merged.cursor;
    host.cursors.set(agent.id, cursor);
    const conversation = mapAgentConversation(hostSnapshot.serverId, agent.workspaceId ?? '', agent, provider, items);
    if (previous?.localDraftId) conversation.localDraftId = previous.localDraftId;
    this.queueTimelineWrite(host, agent.id, [], cursor, items, conversation);
    return conversation;
  }

  private subscribeAgent(serverId: string, host: HostSync, agent: PaseoAgent): void {
    host.agents.set(agent.id, agent);
    const handle = host.api.agents.ref(agent);
    const handleKey = `agent-handle:${agent.id}`;
    if (!host.subscriptions.has(handleKey)) {
      const unsubscribe = handle.subscribe((update) => {
        if (update.kind === 'remove') {
          this.removeAgent(host, update.agentId);
          return;
        }
        host.agents.set(update.agent.id, update.agent);
        this.applyAgentSnapshot(serverId, host, update.agent);
      });
      host.subscriptions.set(handleKey, unsubscribe);
    }
    const timelineKey = `timeline:${agent.id}`;
    if (host.subscriptions.has(timelineKey)) return;
    const subscription = handle.timeline.subscribe((event: PaseoAgentTimelineEvent) => this.onTimelineEvent(serverId, host, agent.id, event));
    host.subscriptions.set(timelineKey, () => {
      void subscription.release();
    });
    void subscription.ready.catch(() => undefined);
  }

  private onTimelineEvent(serverId: string, host: HostSync, agentId: string, event: PaseoAgentTimelineEvent): void {
    if (event.event.type === 'subscription_restored') {
      void this.catchUpTimeline(serverId, host, agentId);
      return;
    }
    if (event.event.type === 'replacement' || event.event.type === 'rewind') {
      void this.refreshTimelineTail(serverId, host, agentId);
      return;
    }
    if (event.event.type === 'error') return;
    const agent = host.agents.get(agentId);
    const conversation = useApp.getState().conversations[agentId];
    if (!agent || !conversation) return;

    const stream = event as Extract<PaseoAgentTimelineEvent, { timestamp: string }>;
    const streamEvent = stream.event;
    switch (streamEvent.type) {
      case 'turn_started':
        host.turnStartedAt.set(agentId, this.timestamp(stream.timestamp));
        useApp.getState().setStatus(agentId, 'running');
        return;
      case 'turn_completed':
        this.finishTurn(agentId, host, 'completed', this.timestamp(stream.timestamp), streamEvent.turnId, stream.timestamp);
        return;
      case 'turn_failed':
        this.finishTurn(agentId, host, 'failed', this.timestamp(stream.timestamp), streamEvent.turnId, stream.timestamp);
        this.applyTimelineItems(agentId, [{
          kind: 'assistant',
          id: `turn-error:${streamEvent.turnId ?? agentId}:${this.timestamp(stream.timestamp)}`,
          createdAt: this.timestamp(stream.timestamp),
          text: streamEvent.error,
        }]);
        return;
      case 'turn_canceled':
        this.finishTurn(agentId, host, 'canceled', this.timestamp(stream.timestamp), streamEvent.turnId, stream.timestamp);
        return;
      case 'permission_requested': {
        const createdAt = this.timestamp(stream.timestamp);
        const previous = conversation.items.find((item) => item.id === `permission:${streamEvent.request.id}`);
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
        const rawSeq = 'seqStart' in stream ? stream.seqStart : 'seq' in stream ? stream.seq : undefined;
        const seq = typeof rawSeq === 'number' ? rawSeq : undefined;
        const epoch = 'epoch' in stream && typeof stream.epoch === 'string' ? stream.epoch : null;
        const timestamp = stream.timestamp;
        if (seq === undefined || !epoch || !timestamp) return;
        const mapped = mapTimelineItem(streamEvent.item, timestamp, epoch, seq, { live: true });
        if (!mapped) return;
        const previousCursor = host.cursors.get(agentId);
        const cursor = mergeCursor(previousCursor, {
          epoch,
          minSeq: seq,
          maxSeq: seq,
          hasOlder: previousCursor?.hasOlder ?? false,
          hasNewer: false,
        });
        host.cursors.set(agentId, cursor);
        this.applyTimelineItems(agentId, [mapped], host, cursor);
        return;
      }
    }
  }

  private applyAgentSnapshot(serverId: string, host: HostSync, agent: PaseoAgent): void {
    if (this.pendingArchiveConversations.has(agent.id)) return;
    const workspaceId = agent.workspaceId;
    if (!workspaceId || !isVisibleAgent(agent, workspaceId)) {
      this.removeAgent(host, agent.id);
      return;
    }
    const existing = useApp.getState().conversations[agent.id];
    if (!existing) {
      const snapshot = this.deps.pool.getSnapshot().hosts.find((entry) => entry.serverId === serverId);
      if (snapshot) void this.syncConversation(snapshot, host, agent, host.providers).then((conversation) => {
        useApp.getState().upsertConversation(conversation);
        void this.cache?.putConversation(conversation);
      });
      return;
    }
    const next = mapAgentConversation(
      serverId,
      workspaceId,
      agent,
      host.providers.find((provider) => provider.id === agent.provider),
      existing.items,
    );
    useApp.getState().upsertConversation({ ...existing, ...next, ...(existing.localDraftId ? { localDraftId: existing.localDraftId } : {}), items: next.items });
    this.queueCurrentConversation(host, agent.id);
  }

  private onAgentUpdate(host: HostSync, update: import('@getpaseo/client').PaseoAgentUpdate): void {
    host.directoryRevision += 1;
    if (update.kind === 'remove') {
      this.removeAgent(host, update.agentId);
      return;
    }
    host.agents.set(update.agent.id, update.agent);
    this.applyAgentSnapshot(update.agent.id ? this.hostIdFor(host) : '', host, update.agent);
  }

  private onWorkspaceUpdate(host: HostSync, update: import('@getpaseo/client').PaseoWorkspaceUpdate): void {
    host.directoryRevision += 1;
    if (update.kind === 'remove') {
      host.workspaces = host.workspaces.filter((workspace) => workspace.id !== update.id);
    } else {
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
    void Promise.all([
      ...mapped.map((workspace) => this.cache?.putWorkspace(workspace)),
      update.kind === 'remove' ? Promise.resolve() : this.cache?.putWorkspace(mapWorkspace(hostId, update.workspace)),
    ]);
    if (update.kind === 'remove') {
      void this.cache?.removeWorkspace(update.id);
      for (const agent of host.agents.values()) if (agent.workspaceId === update.id) this.removeAgent(host, agent.id);
    }
  }

  private onProviderSnapshot(
    host: HostSync,
    snapshot: Parameters<Parameters<PaseoApi['providers']['subscribe']>[0]>[0],
  ): void {
    host.directoryRevision += 1;
    host.providers = mapProviders(snapshot);
    const hostId = this.hostIdFor(host);
    useApp.getState().setProviders(hostId, host.providers);
    void this.cache?.putProviders(hostId, host.providers);
    for (const agent of host.agents.values()) this.applyAgentSnapshot(hostId, host, agent);
  }

  private consumePendingPermission(host: HostSync, conversationId: string, requestId: string): void {
    const agent = host.agents.get(conversationId);
    if (!agent) return;
    host.agents.set(conversationId, {
      ...agent,
      pendingPermissions: agent.pendingPermissions.filter((request) => request.id !== requestId),
    });
  }

  private removeAgent(host: HostSync, agentId: string): void {
    host.agents.delete(agentId);
    this.releaseAgentSubscriptions(host, agentId);
    useApp.getState().removeConversation(agentId);
    host.cursors.delete(agentId);
    void this.cache?.removeConversation(agentId);
  }

  private releaseAgentSubscriptions(host: HostSync, agentId: string): void {
    for (const key of [`agent-handle:${agentId}`, `timeline:${agentId}`]) {
      host.subscriptions.get(key)?.();
      host.subscriptions.delete(key);
    }
  }

  private async refreshTimelineTail(serverId: string, host: HostSync, agentId: string): Promise<void> {
    const agent = host.agents.get(agentId);
    if (!agent) return;
    const result = await host.api.agents.ref(agent).timeline.refetch({ direction: 'tail', limit: 80, projection: 'projected', wholeTurns: true });
    const current = useApp.getState().conversations[agentId]?.items ?? [];
    const merged = mergeTimelinePage(current, host.cursors.get(agentId), result, 'tail');
    const conversation = this.conversation(agentId);
    if (!conversation) return;
    this.applyTimelinePage(serverId, host, agent, merged.items, merged.cursor, conversation, true);
  }

  private async catchUpTimeline(serverId: string, host: HostSync, agentId: string): Promise<void> {
    const cursor = host.cursors.get(agentId);
    const agent = host.agents.get(agentId);
    if (!cursor || !agent) return;
    const result = await host.api.agents.ref(agent).timeline.refetch({
      direction: 'after',
      cursor: { epoch: cursor.epoch, seq: cursor.maxSeq },
      limit: 200,
      projection: 'projected',
    });
    const current = useApp.getState().conversations[agentId]?.items ?? [];
    const merged = mergeTimelinePage(current, cursor, result, 'after');
    const conversation = this.conversation(agentId);
    if (!conversation) return;
    this.applyTimelinePage(serverId, host, agent, merged.items, merged.cursor, conversation, merged.rebuilt);
  }

  private applyTimelinePage(
    serverId: string,
    host: HostSync,
    agent: PaseoAgent,
    items: TimelineItem[],
    cursor: CachedCursor,
    previousConversation: Conversation,
    snapshot: boolean,
  ): void {
    host.cursors.set(agent.id, cursor);
    const conversation = mapAgentConversation(
      serverId,
      agent.workspaceId ?? previousConversation.workspaceId,
      agent,
      host.providers.find((entry) => entry.id === agent.provider),
      mergePendingLocalItems(previousConversation.items, items),
    );
    if (previousConversation.localDraftId) conversation.localDraftId = previousConversation.localDraftId;
    useApp.getState().upsertConversation(conversation);
    const changed = changedItems(previousConversation.items, conversation.items);
    this.queueTimelineWrite(host, agent.id, changed, cursor, snapshot ? conversation.items : undefined, conversation);
  }

  private applyTimelineItems(conversationId: string, incoming: TimelineItem[], host?: HostSync, cursor?: CachedCursor): void {
    const conversation = useApp.getState().conversations[conversationId];
    if (!conversation || incoming.length === 0) return;
    const next = mergeTimelineItems(conversation.items, incoming, 'after');
    if (next.length === conversation.items.length && next.every((item, index) => item === conversation.items[index])) return;
    useApp.getState().replaceTimeline(conversationId, next);
    const changed = changedItems(conversation.items, next);
    if (host && cursor) this.queueTimelineWrite(host, conversationId, changed, cursor, undefined, { ...conversation, items: next });
    else {
      const hostSync = this.hosts.get(conversation.hostId);
      const currentCursor = hostSync?.cursors.get(conversationId);
      if (hostSync && currentCursor) this.queueTimelineWrite(hostSync, conversationId, changed, currentCursor, undefined, { ...conversation, items: next });
    }
  }

  private patchItem(conversationId: string, itemId: string, patch: Partial<TimelineItem>): void {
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

  private finishTurn(
    conversationId: string,
    host: HostSync | undefined,
    status: 'completed' | 'canceled' | 'failed',
    endedAt: number,
    turnId?: string,
    timestamp?: string,
  ): void {
    const startedAt = host?.turnStartedAt.get(conversationId);
    const durationMs = startedAt === undefined ? undefined : Math.max(0, endedAt - startedAt);
    host?.turnStartedAt.delete(conversationId);
    const conversation = this.conversation(conversationId);
    if (conversation) {
      const finalized = conversation.items.flatMap((item) => item.kind === 'thinking' && !item.done
        ? [{ ...item, done: true, durationMs: Math.max(0, endedAt - item.createdAt) }]
        : [item]);
      if (finalized.length !== conversation.items.length || finalized.some((item, index) => item !== conversation.items[index])) {
        useApp.getState().replaceTimeline(conversationId, finalized);
        const changed = changedItems(conversation.items, finalized);
        const cursor = host?.cursors.get(conversationId);
        if (host && cursor) this.queueTimelineWrite(host, conversationId, changed, cursor, undefined, { ...conversation, items: finalized });
      }
      const endItem: TimelineItem = {
        kind: 'turn_end',
        id: `turn-end:${turnId ?? `${conversationId}:${endedAt}`}`,
        createdAt: this.timestamp(timestamp ?? new Date(endedAt).toISOString()),
        status,
        ...(durationMs !== undefined ? { durationMs } : {}),
      };
      this.applyTimelineItems(conversationId, [endItem]);
    }
    useApp.getState().setStatus(conversationId, 'idle');
    if (host) void this.flushConversationWrites(host, conversationId);
  }

  private async persistDirectory(host: ReturnType<typeof mapHost>, workspaces: ReturnType<typeof mapWorkspace>[], providers: Provider[], conversations: Conversation[]): Promise<void> {
    if (!this.cache) return;
    await this.cache.putHost(host);
    await this.cache.putProviders(host.id, providers);
    await Promise.all(workspaces.map((workspace) => this.cache!.putWorkspace(workspace)));
    await Promise.all(conversations.map((conversation) => this.cache!.putConversation(conversation)));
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
      write.snapshot = mergeTimelineItems(write.snapshot, changed, 'after');
    }
    host.pendingWrites.set(conversationId, write);
    if (host.persistTimer) return;
    host.persistTimer = setTimeout(() => {
      host.persistTimer = null;
      void this.flushHostWrites(host);
    }, TIMELINE_PERSIST_DELAY_MS);
  }

  private flushHostWrites(host: HostSync): Promise<void> {
    return this.serializePersistence(host, async () => {
      if (host.persistTimer) {
        clearTimeout(host.persistTimer);
        host.persistTimer = null;
      }
      const pending = [...host.pendingWrites.entries()];
      host.pendingWrites.clear();
      await Promise.all(pending.map(async ([conversationId, write]) => {
        if (write.snapshot) await this.cache?.putTimelineSnapshot(conversationId, write.snapshot, write.cursor);
        else await this.cache?.putTimelineChanges(conversationId, [...write.changes.values()], write.cursor);
        await this.cache?.putConversation(write.conversation);
      }));
    });
  }

  private async flushConversationWrites(host: HostSync, conversationId: string): Promise<void> {
    await this.flushHostWrites(host);
    const write = host.pendingWrites.get(conversationId);
    if (!write) return;
    host.pendingWrites.delete(conversationId);
    await this.serializePersistence(host, async () => {
      if (write.snapshot) await this.cache?.putTimelineSnapshot(conversationId, write.snapshot, write.cursor);
      else await this.cache?.putTimelineChanges(conversationId, [...write.changes.values()], write.cursor);
      await this.cache?.putConversation(write.conversation);
    });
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
    else if (conversation) void this.cache?.putConversation(conversation);
  }

  private conversation(id: string): Conversation | undefined {
    return useApp.getState().conversations[id];
  }

  private currentStatus(host: HostSync, conversationId: string, fallback: Conversation['status'] = 'idle'): Conversation['status'] {
    const agent = host.agents.get(conversationId);
    if (agent?.pendingPermissions.length) return 'permission';
    if (agent?.status === 'running') return 'running';
    const conversation = this.conversation(conversationId);
    return conversation?.status === 'permission' ? 'permission' : fallback;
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

function changedItems(previous: TimelineItem[], next: TimelineItem[]): TimelineItem[] {
  const previousById = new Map(previous.map((item) => [item.id, item]));
  return next.filter((item) => previousById.get(item.id) !== item);
}

function mergePendingLocalItems(previous: TimelineItem[], remote: TimelineItem[]): TimelineItem[] {
  const remoteIds = new Set(remote.map((item) => item.id));
  const pending = previous.filter((item) => item.kind === 'user' && (item.sendStatus === 'sending' || item.sendStatus === 'sent') && !remoteIds.has(item.id));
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

function isAgentConfig(value: unknown): value is AgentConfig {
  if (!value || typeof value !== 'object') return false;
  const config = value as Record<string, unknown>;
  return typeof config.provider === 'string' && typeof config.modelId === 'string' && typeof config.thinkingId === 'string' && typeof config.modeId === 'string';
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

export const paseoDataRuntime = new PaseoDataRuntime({ pool: connectionPool });
