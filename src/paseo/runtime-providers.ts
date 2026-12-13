import type { PaseoApi } from '@getpaseo/client';

import type { SlashCommand } from '../chat/slash';
import { useApp } from '../store/app';
import type { AgentConfig, ProviderQuota } from '@/types';
import type { TetherCache } from './cache';
import { mapAgentConversation, mapProfiles, mapProviders } from './mappers';
import type { HostSync, RuntimeContext } from './runtime-types';

/** Throttle quota requests when opening panels or settings. */
const QUOTA_MIN_INTERVAL_MS = 60_000;

export class RuntimeProviders {
  /** Per-host quota and last fetch time with a 60-second minimum interval. */
  private readonly quotaCache = new Map<string, { at: number; quotas: ProviderQuota[] }>();
  /** Cache commands by host, session, provider, model and mode so model changes trigger refetches. */
  private readonly slashCommands = new Map<string, SlashCommand[]>();

  constructor(
    private readonly ctx: Pick<RuntimeContext, 'getHost' | 'getClient' | 'getCache' | 'hostIdFor' | 'isStopped' | 'now'>,
    private readonly persistDirectory: TetherCache['putDirectorySnapshot'],
  ) {}

  async loadProfiles(hostId: string): Promise<void> {
    const host = this.ctx.getHost(hostId);
    if (!host || this.ctx.isStopped() || host.client.getLastServerInfoMessage()?.features?.agentProfiles !== true) return;
    const request = Symbol();
    host.profileRequest = request;
    try {
      // Only project agentProfiles: daemon config also contains unrelated private settings.
      const { config: { agentProfiles } } = await host.api.config.get();
      if (!this.ctx.isStopped() && this.ctx.getHost(hostId) === host && host.profileRequest === request) {
        useApp.getState().setProfiles(hostId, mapProfiles(agentProfiles));
      }
    } catch {
      // Keep the last successful snapshot; opening the sheet retries.
    }
  }

  syncProfiles(hostId: string, host: HostSync): void {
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

  onProviderSnapshot(
    host: HostSync,
    snapshot: Parameters<Parameters<PaseoApi['providers']['subscribe']>[0]>[0],
  ): void {
    host.providers = mapProviders(snapshot);
    const hostId = this.ctx.hostIdFor(host);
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
    else void this.ctx.getCache()?.putProviders(hostId, host.providers).catch(() => undefined);
  }

  async loadProviderQuota(hostId: string, options: { force?: boolean }): Promise<ProviderQuota[]> {
    const cached = this.quotaCache.get(hostId);
    const now = this.ctx.now();
    if (cached && !options.force && now - cached.at < QUOTA_MIN_INTERVAL_MS) return cached.quotas;
    const host = this.ctx.getHost(hostId);
    if (!host) throw new Error('host_offline');
    const result = await host.api.providers.listUsage();
    const quotas = result.providers.map(mapProviderQuota);
    this.quotaCache.set(hostId, { at: now, quotas });
    useApp.getState().setQuota(hostId, quotas);
    return quotas;
  }

  async listSlashCommands(input: {
    hostId: string;
    conversationId?: string;
    cwd: string;
    config: AgentConfig;
  }): Promise<SlashCommand[]> {
    const agentId = input.conversationId
      ? this.ctx.getHost(input.hostId)?.agents.get(input.conversationId)?.id ?? ''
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
    const client = this.ctx.getClient(input.hostId);
    if (!client) throw new Error('host_offline');
    const payload = await client.listCommands({
      agentId,
      ...(agentId
        ? {}
        : {
          draftConfig: {
            provider: input.config.provider,
            cwd: input.cwd,
            ...(input.config.modelId?.length ? { model: input.config.modelId } : {}),
            ...(input.config.modeId?.length ? { modeId: input.config.modeId } : {}),
            ...(input.config.thinkingId?.length ? { thinkingOptionId: input.config.thinkingId } : {}),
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
