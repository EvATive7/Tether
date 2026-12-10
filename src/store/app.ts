import { create } from 'zustand';

import * as mock from '@/mock/data';
import type {
  AgentConfig,
  Attachment,
  Conversation,
  Host,
  Provider,
  ProviderId,
  TimelineItem,
  Workspace,
} from '@/types';

export type ThemeMode = 'system' | 'light' | 'dark';

type Settings = {
  theme: ThemeMode;
  haptics: boolean;
};

/** 后续接入真实连接后按 hostId 返回该电脑实际支持的 Agent 列表 */
export function providersForHost(_hostId?: string): Provider[] {
  return mock.providers;
}

function defaultForProvider(p: Provider, modelId = p.models[0].id): AgentConfig {
  return {
    provider: p.id,
    modelId,
    thinkingId: p.thinking[Math.min(1, p.thinking.length - 1)].id,
    modeId: p.modes[0].id,
  };
}

/**
 * 新对话配置解析：
 * 有缓存且该 Agent 与模型在当前机器依然可用时沿用缓存；
 * 否则（第一次未调节，或模型已被移除）回到该机器第一个 Agent 的第一个模型。
 */
export function resolveNewChatConfig(hostId: string, cachedByHost: Record<string, AgentConfig>): AgentConfig {
  const agents = providersForHost(hostId);
  const first = agents[0];
  const fallback = defaultForProvider(first);
  const cached = cachedByHost[hostId];
  if (!cached) return fallback;

  const p = agents.find((x) => x.id === cached.provider);
  const m = p?.models.find((x) => x.id === cached.modelId);
  if (!p || !m) return fallback;

  return {
    provider: p.id,
    modelId: m.id,
    thinkingId: p.thinking.some((x) => x.id === cached.thinkingId)
      ? cached.thinkingId
      : p.thinking[Math.min(1, p.thinking.length - 1)].id,
    modeId: p.modes.some((x) => x.id === cached.modeId) ? cached.modeId : p.modes[0].id,
  };
}

type State = {
  hosts: Host[];
  workspaces: Workspace[];
  conversations: Record<string, Conversation>;
  /** 当前选中的电脑与工作区；会话列表、新对话都只在这个范围内 */
  hostId: string;
  workspaceByHost: Record<string, string>;
  /** null = 新对话（空白页） */
  activeId: string | null;
  /** 新对话尚未发送时的配置 */
  draftConfig: AgentConfig;
  /** 按电脑缓存用户在新对话中手动调节的模型配置 */
  cachedConfigByHost: Record<string, AgentConfig>;
  settings: Settings;

  setContext: (hostId: string, workspaceId?: string) => void;
  setDefaultWorkspace: (hostId: string, workspaceId: string) => void;
  open: (id: string | null) => void;
  setDraftConfig: (patch: Partial<AgentConfig>) => void;
  setConversationConfig: (id: string, patch: Partial<Omit<AgentConfig, 'provider'>>) => void;
  createConversation: (title: string) => string;
  appendItem: (id: string, item: TimelineItem) => void;
  patchItem: (id: string, itemId: string, patch: Partial<TimelineItem>) => void;
  setStatus: (id: string, status: Conversation['status']) => void;
  rename: (id: string, title: string) => void;
  archive: (id: string) => Conversation | undefined;
  restore: (c: Conversation) => void;
  addHost: (host: Host, workspace: Workspace) => void;
  renameHost: (id: string, name: string) => void;
  removeHost: (id: string) => void;
  setSettings: (patch: Partial<Settings>) => void;
};

const initialHostId = 'h-desk';

export const useApp = create<State>((set, get) => ({
  hosts: mock.hosts,
  workspaces: mock.workspaces,
  conversations: Object.fromEntries(mock.conversations.map((c) => [c.id, c])),
  hostId: initialHostId,
  workspaceByHost: { 'h-desk': 'w-desk-my', 'h-surface': 'w-surface-my', 'h-mac': 'w-mac-my' },
  activeId: 'c1',
  draftConfig: resolveNewChatConfig(initialHostId, {}),
  cachedConfigByHost: {},
  settings: { theme: 'system', haptics: true },

  setContext: (hostId, workspaceId) =>
    set((s) => {
      const ws = workspaceId ?? s.workspaceByHost[hostId] ?? s.workspaces.find((w) => w.hostId === hostId)?.id;
      if (!ws) return s;
      const changed = hostId !== s.hostId || ws !== s.workspaceByHost[s.hostId];
      return {
        hostId,
        workspaceByHost: { ...s.workspaceByHost, [hostId]: ws },
        activeId: changed ? null : s.activeId,
        draftConfig: changed ? resolveNewChatConfig(hostId, s.cachedConfigByHost) : s.draftConfig,
      };
    }),

  setDefaultWorkspace: (hostId, workspaceId) =>
    set((s) => {
      const resetNew = hostId === s.hostId && workspaceId !== s.workspaceByHost[hostId];
      return {
        workspaceByHost: { ...s.workspaceByHost, [hostId]: workspaceId },
        activeId: resetNew ? null : s.activeId,
        draftConfig: resetNew ? resolveNewChatConfig(hostId, s.cachedConfigByHost) : s.draftConfig,
      };
    }),

  open: (id) =>
    set((s) => (id === null ? { activeId: null, draftConfig: resolveNewChatConfig(s.hostId, s.cachedConfigByHost) } : { activeId: id })),

  setDraftConfig: (patch) =>
    set((s) => {
      let next = { ...s.draftConfig, ...patch };
      const agents = providersForHost(s.hostId);
      if (patch.provider && patch.provider !== s.draftConfig.provider) {
        const p = agents.find((x) => x.id === patch.provider) ?? agents[0];
        next = defaultForProvider(p);
      }
      const nextCache = s.hostId ? { ...s.cachedConfigByHost, [s.hostId]: next } : s.cachedConfigByHost;
      return {
        draftConfig: next,
        cachedConfigByHost: nextCache,
      };
    }),

  setConversationConfig: (id, patch) =>
    set((s) => {
      const c = s.conversations[id];
      if (!c) return s;
      return { conversations: { ...s.conversations, [id]: { ...c, config: { ...c.config, ...patch } } } };
    }),

  createConversation: (title) => {
    const s = get();
    const id = `c${Date.now().toString(36)}`;
    const config = resolveNewChatConfig(s.hostId, s.cachedConfigByHost);
    const conv: Conversation = {
      id,
      hostId: s.hostId,
      workspaceId: s.workspaceByHost[s.hostId],
      title,
      config,
      updatedAt: Date.now(),
      status: 'idle',
      items: [],
    };
    set({ conversations: { ...s.conversations, [id]: conv }, activeId: id });
    return id;
  },

  appendItem: (id, item) =>
    set((s) => {
      const c = s.conversations[id];
      if (!c) return s;
      return {
        conversations: {
          ...s.conversations,
          [id]: { ...c, items: [...c.items, item], updatedAt: Date.now() },
        },
      };
    }),

  patchItem: (id, itemId, patch) =>
    set((s) => {
      const c = s.conversations[id];
      if (!c) return s;
      const idx = c.items.findIndex((i) => i.id === itemId);
      if (idx < 0) return s;
      const items = c.items.slice();
      items[idx] = { ...items[idx], ...patch } as TimelineItem;
      return { conversations: { ...s.conversations, [id]: { ...c, items } } };
    }),

  setStatus: (id, status) =>
    set((s) => {
      const c = s.conversations[id];
      if (!c || c.status === status) return s;
      return { conversations: { ...s.conversations, [id]: { ...c, status } } };
    }),

  rename: (id, title) =>
    set((s) => {
      const c = s.conversations[id];
      if (!c) return s;
      return { conversations: { ...s.conversations, [id]: { ...c, title } } };
    }),

  archive: (id) => {
    const s = get();
    const c = s.conversations[id];
    if (!c) return undefined;
    const rest = { ...s.conversations };
    delete rest[id];
    const nextActive = s.activeId === id ? null : s.activeId;
    set({
      conversations: rest,
      activeId: nextActive,
      draftConfig: nextActive === null ? resolveNewChatConfig(s.hostId, s.cachedConfigByHost) : s.draftConfig,
    });
    return c;
  },

  restore: (c) => set((s) => ({ conversations: { ...s.conversations, [c.id]: c } })),

  addHost: (host, workspace) =>
    set((s) => {
      const hostId = s.hostId || host.id;
      return {
        hosts: [...s.hosts, host],
        workspaces: [...s.workspaces, workspace],
        workspaceByHost: { ...s.workspaceByHost, [host.id]: workspace.id },
        hostId,
        draftConfig: resolveNewChatConfig(hostId, s.cachedConfigByHost),
      };
    }),

  renameHost: (id, name) => set((s) => ({ hosts: s.hosts.map((h) => (h.id === id ? { ...h, name } : h)) })),

  removeHost: (id) =>
    set((s) => {
      const hosts = s.hosts.filter((h) => h.id !== id);
      const hostId = s.hostId === id ? (hosts[0]?.id ?? '') : s.hostId;
      const nextCache = { ...s.cachedConfigByHost };
      delete nextCache[id];
      return {
        hosts,
        workspaces: s.workspaces.filter((w) => w.hostId !== id),
        conversations: Object.fromEntries(Object.entries(s.conversations).filter(([, c]) => c.hostId !== id)),
        hostId,
        cachedConfigByHost: nextCache,
        activeId: s.hostId === id ? null : s.activeId,
        draftConfig: hostId ? resolveNewChatConfig(hostId, nextCache) : s.draftConfig,
      };
    }),

  setSettings: (patch) => set((s) => ({ settings: { ...s.settings, ...patch } })),
}));

export const providerOf = (id: ProviderId) => mock.providers.find((p) => p.id === id) ?? mock.providers[0];
export const allProviders = mock.providers;

export function configLabel(cfg: AgentConfig) {
  const p = providerOf(cfg.provider);
  return p.models.find((m) => m.id === cfg.modelId)?.name ?? p.name;
}

export function useActiveConfig(): { config: AgentConfig; locked: boolean } {
  const activeId = useApp((s) => s.activeId);
  const convConfig = useApp((s) => (s.activeId ? s.conversations[s.activeId]?.config : undefined));
  const draft = useApp((s) => s.draftConfig);
  return { config: convConfig ?? draft, locked: !!activeId };
}

export type PendingAttachment = Attachment;
