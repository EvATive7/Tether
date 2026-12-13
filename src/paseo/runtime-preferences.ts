import { isLanguageSetting, type LanguageSetting } from '../i18n/resolve';
import { useApp } from '../store/app';
import type { AgentConfig, QuotaDisplay, SendBehavior } from '@/types';
import type { RuntimeContext } from './runtime-types';

export class RuntimePreferences {
  private readonly pendingPreferences = new Map<string, unknown>();

  constructor(private readonly ctx: Pick<RuntimeContext, 'getCache' | 'now'>) {}

  restore(cached: Record<string, unknown>) {
    const preferences = { ...cached, ...Object.fromEntries(this.pendingPreferences) };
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
    return { workspaceByHost, workspaceUsedAt, cachedConfigByHost, settings };
  }

  flushPending() {
    return Promise.all([...this.pendingPreferences].map(([key, value]) => this.ctx.getCache()?.putPreference(key, value).catch(() => undefined)));
  }

  removeHost(serverId: string): void {
    this.pendingPreferences.delete(`workspace:${serverId}`);
    this.pendingPreferences.delete(`workspace-used:${serverId}`);
    this.pendingPreferences.delete(`config:${serverId}`);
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
    if (!usedByHost[workspaceId]) usedByHost[workspaceId] = this.ctx.now();
    await Promise.all([
      this.persistPreference(`workspace:${hostId}`, workspaceId),
      this.persistPreference(`workspace-used:${hostId}`, usedByHost),
    ]);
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

  async persistPreference(key: string, value: unknown): Promise<void> {
    this.pendingPreferences.set(key, value);
    const cache = this.ctx.getCache();
    if (cache) await cache.putPreference(key, value);
  }
}

function isAgentConfig(value: unknown): value is AgentConfig {
  if (!value || typeof value !== 'object') return false;
  const config = value as Record<string, unknown>;
  return typeof config.provider === 'string' && typeof config.modelId === 'string' && typeof config.thinkingId === 'string' && typeof config.modeId === 'string';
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
