import { create } from 'zustand';

import { resolveProviderConfig } from '../domain/profile';
import type { LanguageSetting } from '../i18n/resolve';
import { sortWorkspacesForHost } from '../domain/workspace-sort';
import type {
  AgentConfig,
  AgentLaunch,
  AgentProfile,
  Attachment,
  Conversation,
  Host,
  Provider,
  ProviderId,
  ProviderQuota,
  QueuedMessage,
  SelectTextDraft,
  SendBehavior,
  QuotaDisplay,
  TimelineItem,
  Workspace,
} from '@/types';

export type ThemeMode = 'system' | 'light' | 'dark';

type Settings = {
  theme: ThemeMode;
  haptics: boolean;
  /** `'system'` follows the device locale; a language code pins the app language. */
  language: LanguageSetting;
  /** How to send during a run. Queue, steer or interrupt. */
  sendBehavior: SendBehavior;
  /** Display provider quota as used or remaining. */
  quotaDisplay: QuotaDisplay;
};

type HydratedState = {
  hosts?: Host[];
  workspaces?: Workspace[];
  conversations?: Conversation[];
  providersByHost?: Record<string, Provider[]>;
  workspaceByHost?: Record<string, string>;
  workspaceUsedAt?: Record<string, number>;
  cachedConfigByHost?: Record<string, AgentConfig>;
  settings?: Partial<Settings>;
};

const emptyProvider: Provider = { id: '', name: '', models: [], thinking: [], modes: [] };
const providerRegistry = new Map<string, Provider[]>();

/** Return providers hydrated from the daemon or SQLite. */
export function providersForHost(hostId?: string): Provider[] {
  return hostId ? providerRegistry.get(hostId) ?? [] : [];
}

function defaultForProvider(provider: Provider = emptyProvider): AgentConfig {
  return resolveProviderConfig(provider);
}

/**
 * Reuse host preferences for new sessions. Fall back to the first available provider and model for invalid settings.
 */
export function resolveNewChatConfig(hostId: string, cachedByHost: Record<string, AgentConfig>): AgentConfig {
  const providers = providersForHost(hostId);
  const fallback = defaultForProvider(providers[0]);
  const cached = cachedByHost[hostId];
  if (!cached) return fallback;

  const provider = providers.find((entry) => entry.id === cached.provider);
  const model = provider?.models.find((entry) => entry.id === cached.modelId);
  if (!provider || !model) return fallback;

  return resolveProviderConfig(provider, cached);
}

type State = {
  hosts: Host[];
  workspaces: Workspace[];
  conversations: Record<string, Conversation>;
  providersByHost: Record<string, Provider[]>;
  hostId: string;
  workspaceByHost: Record<string, string>;
  workspaceUsedAt: Record<string, number>;
  activeId: string | null;
  draftConfig: AgentConfig;
  draftLaunch?: AgentLaunch;
  profilesByHost: Record<string, AgentProfile[]>;
  cachedConfigByHost: Record<string, AgentConfig>;
  settings: Settings;
  /** Temporary, unpersisted selection content such as code blocks. */
  selectTextDraft: SelectTextDraft | null;
  /** Maintain an outgoing queue only for the currently open session. */
  queues: Record<string, QueuedMessage[]>;
  /** Raw provider quotas by host. */
  quotaByHost: Record<string, ProviderQuota[]>;
  /** Sessions with failed timeline loads show a retry affordance above the list. */
  timelineErrors: Record<string, true>;

  hydrate: (snapshot: HydratedState) => void;
  replaceHostData: (host: Host, workspaces: Workspace[], providers: Provider[], conversations: Conversation[]) => void;
  setHostOnline: (hostId: string, online: boolean) => void;
  setProviders: (hostId: string, providers: Provider[]) => void;
  upsertConversation: (conversation: Conversation) => void;
  replaceConversationId: (draftId: string, conversation: Conversation) => void;
  removeConversation: (id: string) => Conversation | undefined;
  replaceTimeline: (id: string, items: TimelineItem[]) => void;
  setContext: (hostId: string, workspaceId?: string) => void;
  open: (id: string | null) => void;
  setDraftConfig: (patch: Partial<AgentConfig>, launch?: AgentLaunch) => void;
  setProfiles: (hostId: string, profiles: AgentProfile[]) => void;
  setConversationConfig: (id: string, patch: Partial<Omit<AgentConfig, 'provider'>>) => void;
  createConversation: (title: string) => string;
  appendItem: (id: string, item: TimelineItem) => void;
  patchItem: (id: string, itemId: string, patch: Partial<TimelineItem>) => void;
  setStatus: (id: string, status: Conversation['status']) => void;
  rename: (id: string, title: string) => void;
  archive: (id: string) => Conversation | undefined;
  restore: (conversation: Conversation) => void;
  addHost: (host: Host, workspace: Workspace) => void;
  renameHost: (id: string, name: string) => void;
  removeHost: (id: string) => void;
  setSettings: (patch: Partial<Settings>) => void;
  setSelectTextDraft: (draft: SelectTextDraft | null) => void;
  setQueue: (conversationId: string, items: QueuedMessage[]) => void;
  setQuota: (hostId: string, quotas: ProviderQuota[]) => void;
  setTimelineError: (conversationId: string, failed: boolean) => void;
};

function installProviders(hostId: string, providers: Provider[]) {
  providerRegistry.set(hostId, providers);
}

function chooseHost(hosts: Host[], preferred: string): string {
  return hosts.some((host) => host.id === preferred) ? preferred : hosts[0]?.id ?? '';
}

export const useApp = create<State>((set, get) => ({
  hosts: [],
  workspaces: [],
  conversations: {},
  providersByHost: {},
  hostId: '',
  workspaceByHost: {},
  workspaceUsedAt: {},
  activeId: null,
  draftConfig: defaultForProvider(emptyProvider),
  profilesByHost: {},
  cachedConfigByHost: {},
  settings: { theme: 'system', haptics: true, language: 'system', sendBehavior: 'queue', quotaDisplay: 'used' },
  selectTextDraft: null,
  queues: {},
  quotaByHost: {},
  timelineErrors: {},

  hydrate: (snapshot) =>
    set((state) => {
      const hosts = snapshot.hosts ?? state.hosts;
      const providersByHost = snapshot.providersByHost ?? state.providersByHost;
      for (const [hostId, providers] of Object.entries(providersByHost)) installProviders(hostId, providers);
      const hostId = chooseHost(hosts, state.hostId);
      const workspaces = snapshot.workspaces ?? state.workspaces;
      const workspaceByHost = { ...state.workspaceByHost, ...snapshot.workspaceByHost };
      for (const host of hosts) {
        workspaceByHost[host.id] ??= workspaces.find((workspace) => workspace.hostId === host.id)?.id ?? '';
      }
      return {
        hosts,
        workspaces,
        conversations: snapshot.conversations
          ? Object.fromEntries(snapshot.conversations.map((conversation) => [conversation.id, conversation]))
          : state.conversations,
        providersByHost,
        hostId,
        workspaceByHost,
        workspaceUsedAt: snapshot.workspaceUsedAt
          ? { ...state.workspaceUsedAt, ...snapshot.workspaceUsedAt }
          : state.workspaceUsedAt,
        cachedConfigByHost: snapshot.cachedConfigByHost ?? state.cachedConfigByHost,
        settings: { ...state.settings, ...snapshot.settings },
        draftLaunch: undefined,
        draftConfig: hostId
          ? resolveNewChatConfig(hostId, snapshot.cachedConfigByHost ?? state.cachedConfigByHost)
          : state.draftConfig,
      };
    }),

  replaceHostData: (host, workspaces, providers, conversations) =>
    set((state) => {
      installProviders(host.id, providers);
      const nextWorkspaces = [...state.workspaces.filter((workspace) => workspace.hostId !== host.id), ...workspaces];
      const nextConversations = { ...state.conversations };
      for (const conversation of Object.values(nextConversations)) {
        if (conversation.hostId === host.id && !conversation.id.startsWith('draft-')) delete nextConversations[conversation.id];
      }
      for (const conversation of conversations) nextConversations[conversation.id] = conversation;
      const hosts = [...state.hosts.filter((entry) => entry.id !== host.id), host];
      const selected = state.workspaceByHost[host.id];
      const removed = !!selected && !workspaces.some((workspace) => workspace.id === selected);
      const nextSelection = removed
        ? sortWorkspacesForHost(workspaces, host.id, nextConversations, state.workspaceUsedAt)[0]?.id
        : selected || workspaces[0]?.id;
      const workspaceByHost = { ...state.workspaceByHost, [host.id]: nextSelection ?? '' };
      const hostId = state.hostId || host.id;
      const draftConfig = resolveNewChatConfig(hostId, state.cachedConfigByHost);
      return {
        hosts,
        workspaces: nextWorkspaces,
        conversations: nextConversations,
        providersByHost: { ...state.providersByHost, [host.id]: providers },
        workspaceByHost,
        hostId,
        activeId: removed && state.hostId === host.id ? null : state.activeId,
        draftLaunch: (removed && state.hostId === host.id) || draftConfig.provider !== state.draftConfig.provider
          ? undefined : state.draftLaunch,
        draftConfig,
      };
    }),

  setHostOnline: (hostId, online) =>
    set((state) => ({ hosts: state.hosts.map((host) => (host.id === hostId ? { ...host, online } : host)) })),

  setProviders: (hostId, providers) =>
    set((state) => {
      installProviders(hostId, providers);
      const draftConfig = hostId === state.hostId ? resolveNewChatConfig(hostId, state.cachedConfigByHost) : state.draftConfig;
      return {
        providersByHost: { ...state.providersByHost, [hostId]: providers },
        draftConfig,
        draftLaunch: draftConfig.provider === state.draftConfig.provider ? state.draftLaunch : undefined,
      };
    }),

  upsertConversation: (conversation) =>
    set((state) => ({ conversations: { ...state.conversations, [conversation.id]: conversation } })),

  replaceConversationId: (draftId, conversation) =>
    set((state) => {
      const migrated = draftId === conversation.id ? conversation : { ...conversation, localDraftId: draftId };
      const conversations = { ...state.conversations };
      delete conversations[draftId];
      conversations[migrated.id] = migrated;
      return {
        conversations,
        activeId: state.activeId === draftId ? migrated.id : state.activeId,
      };
    }),

  removeConversation: (id) => {
    const state = get();
    const conversation = state.conversations[id];
    if (!conversation) return undefined;
    const conversations = { ...state.conversations };
    delete conversations[id];
    set({ conversations, activeId: state.activeId === id ? null : state.activeId });
    return conversation;
  },

  replaceTimeline: (id, items) =>
    set((state) => {
      const conversation = state.conversations[id];
      if (!conversation || conversation.items === items) return state;
      return { conversations: { ...state.conversations, [id]: { ...conversation, items } } };
    }),

  setContext: (hostId, workspaceId) =>
    set((state) => {
      const ws = workspaceId ?? state.workspaceByHost[hostId] ?? state.workspaces.find((workspace) => workspace.hostId === hostId)?.id;
      if (!ws) return state;
      const changed = hostId !== state.hostId || ws !== state.workspaceByHost[state.hostId];
      return {
        hostId,
        workspaceByHost: { ...state.workspaceByHost, [hostId]: ws },
        workspaceUsedAt: workspaceId ? { ...state.workspaceUsedAt, [ws]: Date.now() } : state.workspaceUsedAt,
        activeId: changed ? null : state.activeId,
        draftLaunch: changed ? undefined : state.draftLaunch,
        draftConfig: changed ? resolveNewChatConfig(hostId, state.cachedConfigByHost) : state.draftConfig,
      };
    }),

  open: (id) =>
    set((state) => (id === null
      ? { activeId: null, draftLaunch: undefined, draftConfig: resolveNewChatConfig(state.hostId, state.cachedConfigByHost) }
      : { activeId: id })),

  setProfiles: (hostId, profiles) =>
    set((state) => ({ profilesByHost: { ...state.profilesByHost, [hostId]: profiles } })),

  setDraftConfig: (patch, launch) =>
    set((state) => {
      let next = { ...state.draftConfig, ...patch };
      const providers = providersForHost(state.hostId);
      if (patch.provider && patch.provider !== state.draftConfig.provider) {
        const provider = providers.find((entry) => entry.id === patch.provider);
        next = provider ? resolveProviderConfig(provider, patch) : defaultForProvider(providers[0]);
      }
      return {
        draftConfig: next,
        draftLaunch: patch.provider === undefined ? state.draftLaunch : next.provider === patch.provider ? launch : undefined,
        cachedConfigByHost: state.hostId ? { ...state.cachedConfigByHost, [state.hostId]: next } : state.cachedConfigByHost,
      };
    }),

  setConversationConfig: (id, patch) =>
    set((state) => {
      const conversation = state.conversations[id];
      if (!conversation) return state;
      return { conversations: { ...state.conversations, [id]: { ...conversation, config: { ...conversation.config, ...patch } } } };
    }),

  createConversation: (title) => {
    const state = get();
    const id = `draft-${globalThis.crypto.randomUUID()}`;
    const conversation: Conversation = {
      id,
      hostId: state.hostId,
      workspaceId: state.workspaceByHost[state.hostId] ?? '',
      title,
      config: resolveNewChatConfig(state.hostId, state.cachedConfigByHost),
      ...(state.draftLaunch ? { launch: state.draftLaunch } : {}),
      creationKey: globalThis.crypto.randomUUID(),
      updatedAt: Date.now(),
      status: 'idle',
      items: [],
    };
    set({ conversations: { ...state.conversations, [id]: conversation }, activeId: id, draftLaunch: undefined });
    return id;
  },

  appendItem: (id, item) =>
    set((state) => {
      const conversation = state.conversations[id];
      if (!conversation) return state;
      return { conversations: { ...state.conversations, [id]: { ...conversation, items: [...conversation.items, item], updatedAt: Date.now() } } };
    }),

  patchItem: (id, itemId, patch) =>
    set((state) => {
      const conversation = state.conversations[id];
      if (!conversation) return state;
      const index = conversation.items.findIndex((item) => item.id === itemId);
      if (index < 0) return state;
      const items = conversation.items.slice();
      items[index] = { ...items[index], ...patch } as TimelineItem;
      return { conversations: { ...state.conversations, [id]: { ...conversation, items } } };
    }),

  setStatus: (id, status) =>
    set((state) => {
      const conversation = state.conversations[id];
      if (!conversation || conversation.status === status) return state;
      return { conversations: { ...state.conversations, [id]: { ...conversation, status } } };
    }),

  rename: (id, title) =>
    set((state) => {
      const conversation = state.conversations[id];
      if (!conversation) return state;
      return { conversations: { ...state.conversations, [id]: { ...conversation, title } } };
    }),

  archive: (id) => get().removeConversation(id),

  restore: (conversation) => set((state) => ({ conversations: { ...state.conversations, [conversation.id]: conversation } })),

  addHost: (host, workspace) =>
    set((state) => {
      const hostId = state.hostId || host.id;
      return {
        hosts: [...state.hosts.filter((entry) => entry.id !== host.id), host],
        workspaces: [...state.workspaces.filter((entry) => entry.id !== workspace.id), workspace],
        workspaceByHost: { ...state.workspaceByHost, [host.id]: workspace.id },
        hostId,
        draftConfig: resolveNewChatConfig(hostId, state.cachedConfigByHost),
      };
    }),

  renameHost: (id, name) => set((state) => ({ hosts: state.hosts.map((host) => (host.id === id ? { ...host, name } : host)) })),

  removeHost: (id) =>
    set((state) => {
      const hosts = state.hosts.filter((host) => host.id !== id);
      const hostId = state.hostId === id ? hosts[0]?.id ?? '' : state.hostId;
      const cachedConfigByHost = { ...state.cachedConfigByHost };
      const workspaceByHost = { ...state.workspaceByHost };
      delete cachedConfigByHost[id];
      delete workspaceByHost[id];
      providerRegistry.delete(id);
      const removedWorkspaceIds = new Set(
        state.workspaces.filter((workspace) => workspace.hostId === id).map((workspace) => workspace.id),
      );
      const workspaceUsedAt = Object.fromEntries(
        Object.entries(state.workspaceUsedAt).filter(([workspaceId]) => !removedWorkspaceIds.has(workspaceId)),
      );
      return {
        hosts,
        workspaces: state.workspaces.filter((workspace) => workspace.hostId !== id),
        conversations: Object.fromEntries(Object.entries(state.conversations).filter(([, conversation]) => conversation.hostId !== id)),
        draftLaunch: state.hostId === id ? undefined : state.draftLaunch,
        profilesByHost: Object.fromEntries(Object.entries(state.profilesByHost).filter(([hostId]) => hostId !== id)),
        providersByHost: Object.fromEntries(Object.entries(state.providersByHost).filter(([hostId]) => hostId !== id)),
        hostId,
        workspaceByHost,
        workspaceUsedAt,
        cachedConfigByHost,
        activeId: state.hostId === id ? null : state.activeId,
        draftConfig: hostId ? resolveNewChatConfig(hostId, cachedConfigByHost) : state.draftConfig,
      };
    }),

  setSettings: (patch) => set((state) => ({ settings: { ...state.settings, ...patch } })),

  setSelectTextDraft: (draft) => set({ selectTextDraft: draft }),

  setQueue: (conversationId, items) =>
    set((state) => {
      const current = state.queues[conversationId];
      if (!items.length) {
        if (!current) return state;
        const queues = { ...state.queues };
        delete queues[conversationId];
        return { queues };
      }
      if (current && current.length === items.length && current.every((item, index) => item === items[index])) return state;
      return { queues: { ...state.queues, [conversationId]: items } };
    }),

  setQuota: (hostId, quotas) =>
    set((state) => ({ quotaByHost: { ...state.quotaByHost, [hostId]: quotas } })),

  setTimelineError: (conversationId, failed) =>
    set((state) => {
      const current = state.timelineErrors[conversationId] === true;
      if (current === failed) return state;
      const timelineErrors = { ...state.timelineErrors };
      if (failed) timelineErrors[conversationId] = true;
      else delete timelineErrors[conversationId];
      return { timelineErrors };
    }),
}));

export const providerOf = (id: ProviderId, hostId = useApp.getState().hostId): Provider =>
  providersForHost(hostId).find((provider) => provider.id === id) ?? emptyProvider;

export const allProviders: Provider[] = [];

/** Human-readable model name, or `undefined` when nothing is configured (callers translate the fallback). */
export function configLabel(config: AgentConfig): string | undefined {
  const provider = providerOf(config.provider);
  return (provider.models.find((model) => model.id === config.modelId)?.name ?? provider.name) || undefined;
}

/** Claude-style composer pill label: `ModelName ThinkingName` when thinking options exist. */
/** Return model and reasoning effort separately for independent composer styling. */
export function composerConfigLabel(config: AgentConfig): { model: string; thinking?: string } | undefined {
  const provider = providerOf(config.provider);
  const modelName = (provider.models.find((model) => model.id === config.modelId)?.name ?? provider.name) || undefined;
  if (!modelName) return undefined;
  const thinkingOptions = provider.thinkingByModel?.[config.modelId] ?? provider.thinking;
  if (thinkingOptions.length <= 1 || !config.thinkingId) return { model: modelName };
  const thinkingName = thinkingOptions.find((option) => option.id === config.thinkingId)?.name;
  return { model: modelName, thinking: thinkingName };
}

export function useActiveConfig(): { config: AgentConfig; locked: boolean } {
  const activeId = useApp((state) => state.activeId);
  const conversationConfig = useApp((state) => (state.activeId ? state.conversations[state.activeId]?.config : undefined));
  const draft = useApp((state) => state.draftConfig);
  return { config: conversationConfig ?? draft, locked: !!activeId };
}

export type PendingAttachment = Attachment;
