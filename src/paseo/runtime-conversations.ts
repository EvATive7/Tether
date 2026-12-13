import type { PaseoAgent } from '@getpaseo/client';

import { useApp } from '../store/app';
import type { Conversation, PermissionDecision, TimelineItem } from '@/types';
import { searchItemsSnippet } from './cache';
import type { HostSync, RuntimeContext } from './runtime-types';
import { updateAgentConfiguration, updateAgentName } from './sdk';

interface ConversationActions {
  flushLiveTimeline(conversationId: string): void;
  releaseTimeline(host: HostSync, conversationId: string): void;
  queueCurrentConversation(host: HostSync, conversationId: string): void;
  patchItem(conversationId: string, itemId: string, patch: Partial<TimelineItem>): void;
  applyAgentSnapshot(serverId: string, host: HostSync, agent: PaseoAgent): void;
}

export class RuntimeConversations {
  private readonly pendingArchiveConversations = new Map<string, Conversation>();
  private readonly permissionResponses = new Map<string, Promise<void>>();

  constructor(
    private readonly ctx: Pick<RuntimeContext, 'getCache' | 'getHost' | 'getClient' | 'hostIdFor'>,
    private readonly actions: ConversationActions,
  ) {}

  isArchivePending(conversationId: string): boolean {
    return this.pendingArchiveConversations.has(conversationId);
  }

  pendingArchiveIds() {
    return this.pendingArchiveConversations.keys();
  }

  removeHost(serverId: string): void {
    for (const [conversationId, conversation] of this.pendingArchiveConversations) {
      if (conversation.hostId === serverId) this.pendingArchiveConversations.delete(conversationId);
    }
  }

  async renameConversation(conversationId: string, title: string): Promise<void> {
    const conversation = useApp.getState().conversations[conversationId];
    if (!conversation) throw new Error('conversation_not_found');
    const client = this.ctx.getClient(conversation.hostId);
    if (!client) throw new Error('host_offline');
    const previousTitle = conversation.title;
    useApp.getState().rename(conversationId, title);
    try {
      await updateAgentName(client, conversationId, title);
      const host = this.ctx.getHost(conversation.hostId);
      const agent = host?.agents.get(conversationId);
      if (agent && host) host.agents.set(conversationId, { ...agent, title });
      const updated = useApp.getState().conversations[conversationId];
      if (updated) await this.ctx.getCache()?.putConversation(updated);
    } catch (error) {
      useApp.getState().rename(conversationId, previousTitle);
      throw error;
    }
  }

  async archiveConversation(conversationId: string, fallback?: Conversation): Promise<void> {
    // Flush pending chunks so the archived snapshot contains the full text.
    this.actions.flushLiveTimeline(conversationId);
    const conversation = useApp.getState().conversations[conversationId] ?? fallback;
    if (!conversation) return;
    const host = this.ctx.getHost(conversation.hostId);
    const isLocalDraft = !!conversation.creationKey || conversationId.startsWith('draft-');
    if (!isLocalDraft) {
      if (!host) throw new Error('host_offline');
      await host.api.agents.ref(conversationId).archive();
    }
    host?.agents.delete(conversationId);
    this.pendingArchiveConversations.delete(conversationId);
    if (host) this.actions.releaseTimeline(host, conversationId);
    useApp.getState().removeConversation(conversationId);
    host?.cursors.delete(conversationId);
    await this.ctx.getCache()?.removeConversation(conversationId);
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

  async updateConfiguration(conversationId: string, patch: { modelId?: string; thinkingId?: string; modeId?: string }): Promise<void> {
    const conversation = useApp.getState().conversations[conversationId];
    if (!conversation) return;
    const client = this.ctx.getClient(conversation.hostId);
    if (!client) throw new Error('host_offline');
    const safePatch = Object.fromEntries(Object.entries(patch).filter(([, value]) => value !== undefined && value.length > 0)) as typeof patch;
    if (!Object.keys(safePatch).length) return;
    await updateAgentConfiguration(client, conversationId, safePatch);
    useApp.getState().setConversationConfig(conversationId, safePatch);
    const host = this.ctx.getHost(conversation.hostId);
    if (host) this.actions.queueCurrentConversation(host, conversationId);
  }

  respondToPermission(conversationId: string, requestId: string, decision: PermissionDecision): Promise<void> {
    const key = `${conversationId}:${requestId}`;
    const pending = this.permissionResponses.get(key);
    if (pending) return pending;

    const conversation = useApp.getState().conversations[conversationId];
    const host = conversation ? this.ctx.getHost(conversation.hostId) : undefined;
    if (!conversation || !host) return Promise.resolve();

    const request = (async () => {
      await host.api.agents.ref(conversationId).respondToPermission({
        requestId,
        response: permissionResponsePayload(decision),
      });
      const item = useApp.getState().conversations[conversationId]?.items.find((entry) => entry.id === `permission:${requestId}`);
      if (item?.kind === 'permission') {
        this.actions.patchItem(conversationId, item.id, {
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

  consumePendingPermission(host: HostSync, conversationId: string, requestId: string): void {
    const agent = host.agents.get(conversationId);
    if (!agent) return;
    const updated = {
      ...agent,
      pendingPermissions: agent.pendingPermissions.filter((request) => request.id !== requestId),
    };
    host.agents.set(conversationId, updated);
    this.actions.applyAgentSnapshot(this.ctx.hostIdFor(host), host, updated);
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
    const cached = await this.ctx.getCache()?.searchTimelineConversations(hostId, workspaceId, trimmed).catch(() => ({})) ?? {};
    return { ...cached, ...inMemory };
  }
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
