import { create } from 'zustand';

import * as mock from '@/mock/data';
import type {
  AgentConfig,
  Attachment,
  Conversation,
  Host,
  ProviderId,
  TimelineItem,
  Workspace,
} from '@/types';

export type ThemeMode = 'system' | 'light' | 'dark';

type Settings = {
  theme: ThemeMode;
  defaults: AgentConfig;
  haptics: boolean;
};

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

const defaults: AgentConfig = {
  provider: 'claude',
  modelId: 'opus',
  thinkingId: 'high',
  modeId: 'default',
};

export const useApp = create<State>((set, get) => ({
  hosts: mock.hosts,
  workspaces: mock.workspaces,
  conversations: Object.fromEntries(mock.conversations.map((c) => [c.id, c])),
  hostId: 'h-desk',
  workspaceByHost: { 'h-desk': 'w-desk-my', 'h-surface': 'w-surface-my', 'h-mac': 'w-mac-my' },
  activeId: 'c1',
  draftConfig: defaults,
  settings: { theme: 'system', defaults, haptics: true },

  setContext: (hostId, workspaceId) =>
    set((s) => {
      const ws = workspaceId ?? s.workspaceByHost[hostId] ?? s.workspaces.find((w) => w.hostId === hostId)?.id;
      if (!ws) return s;
      const changed = hostId !== s.hostId || ws !== s.workspaceByHost[s.hostId];
      return {
        hostId,
        workspaceByHost: { ...s.workspaceByHost, [hostId]: ws },
        activeId: changed ? null : s.activeId,
      };
    }),

  setDefaultWorkspace: (hostId, workspaceId) =>
    set((s) => ({
      workspaceByHost: { ...s.workspaceByHost, [hostId]: workspaceId },
      activeId: hostId === s.hostId && workspaceId !== s.workspaceByHost[hostId] ? null : s.activeId,
    })),

  open: (id) =>
    set((s) => (id === null ? { activeId: null, draftConfig: s.settings.defaults } : { activeId: id })),

  setDraftConfig: (patch) =>
    set((s) => {
      const next = { ...s.draftConfig, ...patch };
      if (patch.provider && patch.provider !== s.draftConfig.provider) {
        const p = mock.providers.find((x) => x.id === patch.provider)!;
        next.modelId = p.models[0].id;
        next.thinkingId = p.thinking[Math.min(1, p.thinking.length - 1)].id;
        next.modeId = p.modes[0].id;
      }
      return { draftConfig: next };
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
    const conv: Conversation = {
      id,
      hostId: s.hostId,
      workspaceId: s.workspaceByHost[s.hostId],
      title,
      config: s.draftConfig,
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
    set({ conversations: rest, activeId: s.activeId === id ? null : s.activeId });
    return c;
  },

  restore: (c) => set((s) => ({ conversations: { ...s.conversations, [c.id]: c } })),

  addHost: (host, workspace) =>
    set((s) => ({
      hosts: [...s.hosts, host],
      workspaces: [...s.workspaces, workspace],
      workspaceByHost: { ...s.workspaceByHost, [host.id]: workspace.id },
      hostId: s.hostId || host.id,
    })),

  renameHost: (id, name) => set((s) => ({ hosts: s.hosts.map((h) => (h.id === id ? { ...h, name } : h)) })),

  removeHost: (id) =>
    set((s) => {
      const hosts = s.hosts.filter((h) => h.id !== id);
      const hostId = s.hostId === id ? (hosts[0]?.id ?? '') : s.hostId;
      return {
        hosts,
        workspaces: s.workspaces.filter((w) => w.hostId !== id),
        conversations: Object.fromEntries(Object.entries(s.conversations).filter(([, c]) => c.hostId !== id)),
        hostId,
        activeId: s.hostId === id ? null : s.activeId,
      };
    }),

  setSettings: (patch) => set((s) => ({ settings: { ...s.settings, ...patch } })),
}));

export const providerOf = (id: ProviderId) => mock.providers.find((p) => p.id === id)!;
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
