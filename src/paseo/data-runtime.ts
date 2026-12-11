import { File } from 'expo-file-system';
import type { PaseoAgentTimelineEvent, PaseoApi, PaseoAgent, PaseoWorkspace } from '@getpaseo/client';

import { TetherCache, type CachedCursor } from './cache';
import { mergeTimelinePage } from './timeline-sync';
import { mapAgentConversation, mapHost, mapPermissionItem, mapProviders, mapTimelineItem, mapWorkspace, mergeTimelineItems, isVisibleAgent } from './mappers';
import type { ConnectionPoolSnapshot, HostConnectionSnapshot, PaseoConnectionPool } from './connection-pool';
import { createMobileApi, cancelAgent, updateAgentConfiguration, uploadFile, type MobileDaemonClient } from './sdk';
import { openTetherCache } from './sqlite-cache';
import { connectionPool } from './runtime';
import { useApp } from '@/store/app';
import type { Conversation, Provider, TimelineItem, Attachment } from '@/types';

export type DataRuntimeDependencies = {
  pool: Pick<PaseoConnectionPool, 'start' | 'getSnapshot' | 'getClient' | 'subscribe'>;
  openCache?: () => Promise<TetherCache>;
};

type HostSync = {
  api: PaseoApi;
  subscriptions: Map<string, () => void>;
  cursors: Map<string, CachedCursor>;
};

export class PaseoDataRuntime {
  private readonly deps: DataRuntimeDependencies;
  private cache: TetherCache | null = null;
  private readonly hosts = new Map<string, HostSync>();
  private readonly hostSyncs = new Map<string, Promise<void>>();
  private readonly loadingOlder = new Set<string>();
  private unsubscribePool: (() => void) | null = null;
  private startPromise: Promise<void> | null = null;

  constructor(deps: DataRuntimeDependencies) {
    this.deps = deps;
  }

  async start(): Promise<void> {
    if (this.startPromise) return this.startPromise;
    this.startPromise = this.startInternal();
    try {
      await this.startPromise;
    } finally {
      this.startPromise = null;
    }
  }

  async send(conversationId: string, text: string, attachments: Attachment[] = []): Promise<void> {
    const state = useApp.getState();
    const conversation = state.conversations[conversationId];
    if (!conversation) throw new Error('conversation_not_found');
    const client = this.deps.pool.getClient(conversation.hostId);
    const host = this.hosts.get(conversation.hostId);
    if (!client || !host) throw new Error('host_offline');

    const clientMessageId = `msg-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
    const optimistic: TimelineItem = {
      kind: 'user',
      id: clientMessageId,
      clientMessageId,
      createdAt: Date.now(),
      text,
      ...(attachments.length ? { attachments: attachments.map((attachment) => ({ ...attachment, progress: 0 })) } : {}),
    };
    useApp.getState().appendItem(conversationId, optimistic);
    useApp.getState().setStatus(conversationId, 'running');

    let handle = host.api.agents.ref(conversationId);
    if (!handle.current()) {
      const workspace = useApp.getState().workspaces.find((entry) => entry.id === conversation.workspaceId);
      if (!workspace) throw new Error('workspace_not_found');
      handle = await host.api.agents.create({
        agentId: conversationId,
        cwd: workspace.path,
        title: conversation.title,
        config: {
          provider: `${conversation.config.provider}/${conversation.config.modelId}`,
          modeId: conversation.config.modeId,
          thinkingOptionId: conversation.config.thinkingId,
        },
      });
      const createdAgent = handle.current();
      if (createdAgent) this.subscribeTimeline(conversation.hostId, host, createdAgent, useApp.getState().providersByHost[conversation.hostId]?.find((entry) => entry.id === conversation.config.provider));
    }

    try {
      const uploaded = await uploadAttachments(client, attachments);
      await handle.send(text, {
        messageId: clientMessageId,
        activeTurnBehavior: 'queue',
        ...(uploaded.length ? { attachments: uploaded } : {}),
      });
    } catch (error) {
      useApp.getState().setStatus(conversationId, 'idle');
      useApp.getState().appendItem(conversationId, {
        kind: 'assistant',
        id: `error-${clientMessageId}`,
        createdAt: Date.now(),
        text: error instanceof Error ? error.message : '发送失败',
      });
      throw error;
    }
  }

  async persistWorkspace(hostId: string, workspaceId: string): Promise<void> {
    await this.cache?.putPreference(`workspace:${hostId}`, workspaceId);
  }

  async persistConfig(hostId: string, config: import('@/types').AgentConfig): Promise<void> {
    await this.cache?.putPreference(`config:${hostId}`, config);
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
      await this.cache?.putTimeline(conversationId, merged.items, merged.cursor);
      await this.cache?.putConversation({ ...conversation, items: merged.items });
    } finally {
      this.loadingOlder.delete(conversationId);
    }
  }
  async updateConfiguration(conversationId: string, patch: { modelId?: string; thinkingId?: string; modeId?: string }): Promise<void> {
    const conversation = useApp.getState().conversations[conversationId];
    if (!conversation) return;
    const client = this.deps.pool.getClient(conversation.hostId);
    if (!client) throw new Error('host_offline');
    await updateAgentConfiguration(client, conversationId, patch);
    useApp.getState().setConversationConfig(conversationId, patch);
  }

  async respondToPermission(conversationId: string, requestId: string, allowed: boolean): Promise<void> {
    const conversation = useApp.getState().conversations[conversationId];
    const host = conversation ? this.hosts.get(conversation.hostId) : undefined;
    if (!conversation || !host) return;
    await host.api.agents.ref(conversationId).respondToPermission({
      requestId,
      response: allowed ? { behavior: 'allow' } : { behavior: 'deny', interrupt: false },
    });
    const item = conversation.items.find((entry) => entry.id === `permission:${requestId}`);
    if (item?.kind === 'permission') {
      useApp.getState().patchItem(conversationId, item.id, { status: allowed ? 'allowed' : 'denied' });
    }
    useApp.getState().setStatus(conversationId, 'running');
  }

  async cancel(conversationId: string): Promise<void> {
    const conversation = useApp.getState().conversations[conversationId];
    if (!conversation) return;
    const client = this.deps.pool.getClient(conversation.hostId);
    if (!client) return;
    await cancelAgent(client, conversationId);
    useApp.getState().setStatus(conversationId, 'idle');
  }

  async stop(): Promise<void> {
    this.unsubscribePool?.();
    this.unsubscribePool = null;
    for (const host of this.hosts.values()) {
      for (const unsubscribe of host.subscriptions.values()) unsubscribe();
      await host.api.dispose().catch(() => undefined);
    }
    this.hosts.clear();
  }

  private async startInternal(): Promise<void> {
    this.cache = await (this.deps.openCache ?? openTetherCache)();
    const cached = await this.cache.hydrate();
    const workspaceByHost = Object.fromEntries(
      Object.entries(cached.preferences)
        .filter(([key, value]) => key.startsWith('workspace:') && typeof value === 'string')
        .map(([key, value]) => [key.slice('workspace:'.length), value]),
    ) as Record<string, string>;
    const cachedConfigByHost = Object.fromEntries(
      Object.entries(cached.preferences)
        .filter(([key, value]) => key.startsWith('config:') && isAgentConfig(value))
        .map(([key, value]) => [key.slice('config:'.length), value]),
    ) as Record<string, import('@/types').AgentConfig>;
    useApp.getState().hydrate({ ...cached, workspaceByHost, cachedConfigByHost });
    await this.deps.pool.start();
    this.unsubscribePool = this.deps.pool.subscribe(() => {
      void this.syncPool(this.deps.pool.getSnapshot());
    });
    await this.syncPool(this.deps.pool.getSnapshot());
  }

  private async syncPool(snapshot: ConnectionPoolSnapshot): Promise<void> {
    const liveIds = new Set(snapshot.hosts.map((host) => host.serverId));
    for (const [serverId, host] of this.hosts) {
      if (liveIds.has(serverId)) continue;
      for (const unsubscribe of host.subscriptions.values()) unsubscribe();
      await host.api.dispose().catch(() => undefined);
      this.hosts.delete(serverId);
      useApp.getState().removeHost(serverId);
      await this.cache?.removeHost(serverId);
    }
    await Promise.all(snapshot.hosts.map((host) => this.syncHost(host)));
  }

  private syncHost(hostSnapshot: HostConnectionSnapshot): Promise<void> {
    const existing = this.hostSyncs.get(hostSnapshot.serverId);
    if (existing) return existing;
    const promise = this.syncHostInternal(hostSnapshot);
    this.hostSyncs.set(hostSnapshot.serverId, promise);
    void promise.then(
      () => {
        if (this.hostSyncs.get(hostSnapshot.serverId) === promise) this.hostSyncs.delete(hostSnapshot.serverId);
      },
      () => {
        if (this.hostSyncs.get(hostSnapshot.serverId) === promise) this.hostSyncs.delete(hostSnapshot.serverId);
      },
    );
    return promise;
  }

  private async syncHostInternal(hostSnapshot: HostConnectionSnapshot): Promise<void> {
    const client = this.deps.pool.getClient(hostSnapshot.serverId);
    if (!client || hostSnapshot.phase !== 'online') {
      useApp.getState().setHostOnline(hostSnapshot.serverId, false);
      return;
    }
    useApp.getState().setHostOnline(hostSnapshot.serverId, true);
    let host = this.hosts.get(hostSnapshot.serverId);
    if (!host) {
      host = { api: createMobileApi(client), subscriptions: new Map(), cursors: new Map() };
      this.hosts.set(hostSnapshot.serverId, host);
    }

    try {
      const workspaces = await listAllWorkspaces(host.api);
      const providers = mapProviders(await host.api.providers.snapshot({}));
      const agents = await listAllAgents(host.api);
      const mappedWorkspaces = workspaces.map((workspace) => mapWorkspace(hostSnapshot.serverId, workspace));
      const workspaceIds = new Set(mappedWorkspaces.map((workspace) => workspace.id));
      const visibleAgents = agents.filter((agent) => agent.workspaceId && workspaceIds.has(agent.workspaceId) && isVisibleAgent(agent, agent.workspaceId));
      const conversations = await Promise.all(visibleAgents.map((agent) => this.syncConversation(hostSnapshot, host, agent, providers)));
      const displayHost = mapHost(
        hostSnapshot.serverId,
        hostSnapshot.displayName,
        hostSnapshot.relay,
        true,
        mappedWorkspaces[0]?.path,
      );
      useApp.getState().replaceHostData(displayHost, mappedWorkspaces, providers, conversations);
      await this.persistDirectory(displayHost, mappedWorkspaces, providers, conversations);
    } catch {
      useApp.getState().setHostOnline(hostSnapshot.serverId, false);
    }
  }

  private async syncConversation(
    hostSnapshot: HostConnectionSnapshot,
    host: HostSync,
    agent: PaseoAgent,
    providers: Provider[],
  ): Promise<Conversation> {
    const provider = providers.find((entry) => entry.id === agent.provider);
    const handle = host.api.agents.ref(agent);
    const result = await handle.timeline.refetch({ direction: 'tail', limit: 80, projection: 'projected', wholeTurns: true });
    const merged = mergeTimelinePage([], undefined, result, 'tail');
    const items = merged.items;
    const cursor = merged.cursor;
    host.cursors.set(agent.id, cursor);
    const conversation = mapAgentConversation(hostSnapshot.serverId, agent.workspaceId ?? '', agent, provider, items);
    await this.cache?.putTimeline(agent.id, items, cursor);
    await this.cache?.putConversation(conversation);
    this.subscribeTimeline(hostSnapshot.serverId, host, agent, provider);
    return conversation;
  }

  private subscribeTimeline(serverId: string, host: HostSync, agent: PaseoAgent, provider: Provider | undefined): void {
    if (host.subscriptions.has(agent.id)) return;
    const handle = host.api.agents.ref(agent);
    const subscription = handle.timeline.subscribe((event: PaseoAgentTimelineEvent) => {
      if (event.event.type === 'subscription_restored') {
        void this.catchUpTimeline(serverId, host, agent, provider);
        return;
      }
      if (event.event.type === 'replacement' || event.event.type === 'rewind') {
        void this.refreshTimelineTail(serverId, host, agent, provider);
        return;
      }
      if (event.event.type === 'permission_requested') {
        const item = mapPermissionItem(event.event.request);
        const current = useApp.getState().conversations[agent.id];
        if (current && !current.items.some((entry) => entry.id === item.id)) useApp.getState().appendItem(agent.id, item);
        useApp.getState().setStatus(agent.id, 'permission');
        return;
      }
      if (event.event.type === 'permission_resolved') {
        useApp.getState().patchItem(agent.id, `permission:${event.event.requestId}`, {
          status: event.event.resolution.behavior === 'allow' ? 'allowed' : 'denied',
        });
        useApp.getState().setStatus(agent.id, 'running');
        return;
      }
      if (event.event.type === 'attention_required') {
        useApp.getState().setStatus(agent.id, event.event.reason === 'permission' ? 'permission' : 'idle');
        return;
      }
      const rawSeq = 'seqStart' in event ? event.seqStart : 'seq' in event ? event.seq : undefined;
      const seq = typeof rawSeq === 'number' ? rawSeq : undefined;
      const epoch = 'epoch' in event && typeof event.epoch === 'string' ? event.epoch : null;
      if (event.event.type !== 'timeline' || seq === undefined || !epoch || !('timestamp' in event)) return;
      const mapped = mapTimelineItem(event.event.item, event.timestamp, epoch, seq, 0);
      if (!mapped) return;
      void this.applyTimelineUpdate(serverId, host, agent, provider, mapped, {
        epoch,
        minSeq: seq,
        maxSeq: seq,
        hasOlder: host.cursors.get(agent.id)?.hasOlder ?? false,
        hasNewer: false,
      });
    });
    host.subscriptions.set(agent.id, () => {
      void subscription.release();
    });
  }

  private async refreshTimelineTail(serverId: string, host: HostSync, agent: PaseoAgent, provider: Provider | undefined): Promise<void> {
    const result = await host.api.agents.ref(agent).timeline.refetch({ direction: 'tail', limit: 80, projection: 'projected', wholeTurns: true });
    const current = useApp.getState().conversations[agent.id]?.items ?? [];
    const merged = mergeTimelinePage(current, host.cursors.get(agent.id), result, 'tail');
    await this.applyTimelineUpdate(serverId, host, agent, provider, merged.items, merged.cursor, true);
  }
  private async catchUpTimeline(serverId: string, host: HostSync, agent: PaseoAgent, provider: Provider | undefined): Promise<void> {
    const cursor = host.cursors.get(agent.id);
    if (!cursor) return;
    const result = await host.api.agents.ref(agent).timeline.refetch({
      direction: 'after',
      cursor: { epoch: cursor.epoch, seq: cursor.maxSeq },
      limit: 200,
      projection: 'projected',
    });
    const current = useApp.getState().conversations[agent.id]?.items ?? [];
    const merged = mergeTimelinePage(current, cursor, result, 'after');
    await this.applyTimelineUpdate(serverId, host, agent, provider, merged.items, merged.cursor, true);
  }


  private async applyTimelineUpdate(
    serverId: string,
    host: HostSync,
    agent: PaseoAgent,
    provider: Provider | undefined,
    update: TimelineItem | TimelineItem[],
    cursor: CachedCursor,
    alreadyMerged = false,
  ): Promise<void> {
    const previous = useApp.getState().conversations[agent.id]?.items ?? [];
    const items = alreadyMerged ? update as TimelineItem[] : mergeTimelineItems(previous, [update as TimelineItem], 'after');
    host.cursors.set(agent.id, cursor);
    const current = useApp.getState().conversations[agent.id];
    const conversation = mapAgentConversation(serverId, agent.workspaceId ?? '', agent, provider, items);
    useApp.getState().upsertConversation(current ? { ...current, items, updatedAt: conversation.updatedAt, status: conversation.status } : conversation);
    await this.cache?.putTimeline(agent.id, items, cursor);
    await this.cache?.putConversation(current ? { ...current, items, updatedAt: conversation.updatedAt, status: conversation.status } : conversation);
  }

  private async persistDirectory(host: ReturnType<typeof mapHost>, workspaces: ReturnType<typeof mapWorkspace>[], providers: Provider[], conversations: Conversation[]): Promise<void> {
    if (!this.cache) return;
    await this.cache.putHost(host);
    await this.cache.putProviders(host.id, providers);
    await Promise.all(workspaces.map((workspace) => this.cache!.putWorkspace(workspace)));
    await Promise.all(conversations.map((conversation) => this.cache!.putConversation(conversation)));
  }
}

function isAgentConfig(value: unknown): value is import('@/types').AgentConfig {
  if (!value || typeof value !== 'object') return false;
  const config = value as Record<string, unknown>;
  return typeof config.provider === 'string' && typeof config.modelId === 'string' && typeof config.thinkingId === 'string' && typeof config.modeId === 'string';
}

async function uploadAttachments(client: MobileDaemonClient, attachments: Attachment[]) {
  const uploaded: Awaited<ReturnType<typeof uploadFile>>[] = [];
  for (const attachment of attachments) {
    if (!attachment.uri) continue;
    const file = new File(attachment.uri);
    uploaded.push(await uploadFile(client, {
      fileName: attachment.name,
      mimeType: attachment.mimeType,
      bytes: await file.bytes(),
    }));
  }
  return uploaded;
}

async function listAllWorkspaces(api: PaseoApi): Promise<PaseoWorkspace[]> {
  const first = await api.workspaces.list({ includeBackground: false, page: { limit: 200 } });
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

async function listAllAgents(api: PaseoApi): Promise<PaseoAgent[]> {
  const first = await api.agents.list({ scope: 'active', includeBackground: false, page: { limit: 200 } });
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

export const paseoDataRuntime = new PaseoDataRuntime({ pool: connectionPool });
