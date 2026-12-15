import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PaseoAgent, PaseoApi, PaseoWorkspace } from '@getpaseo/client';

import { PaseoDataRuntime, hasStreamingItems, type DataRuntimeDependencies } from './data-runtime';
import { canArchiveChild, childConversations, drawerConversations, subagentCounts } from './subagents';
import { buildRows } from '../chat/timeline';
import type { TetherCache } from './cache';
import type { ConnectionPoolSnapshot, HostConnectionSnapshot, PaseoConnectionPool } from './connection-pool';
import { useApp } from '../store/app';
import type { Conversation, Host, Provider, TimelineItem, Workspace } from '@/types';

vi.mock('./runtime', () => ({ connectionPool: {} }));
vi.mock('./sqlite-cache', () => ({ openTetherCache: vi.fn() }));
vi.mock('expo-file-system', () => ({
  FileMode: { ReadOnly: 'r' },
  File: class {},
}));

const SERVER_ID = 'host-1';
const AGENT_ID = '11111111-1111-4111-8111-111111111111';
const CREATED_ID = '22222222-2222-4222-8222-222222222222';
const hostSnapshot: HostConnectionSnapshot = {
  serverId: SERVER_ID,
  displayName: 'Desk',
  relay: 'relay.test',
  phase: 'online',
  errorCode: null,
  nextRetryAt: null,
  connectedAt: '2025-01-01T00:00:00.000Z',
  lastOnlineAt: null,
  livenessRttMs: null,
  generation: 1,
};

function agent(id = AGENT_ID, partial: Partial<PaseoAgent> = {}): PaseoAgent {
  return {
    id,
    provider: 'provider-1',
    cwd: 'C:\\work',
    workspaceId: 'workspace-1',
    model: 'model-1',
    createdAt: '2025-01-01T00:00:00.000Z',
    updatedAt: '2025-01-01T00:00:00.000Z',
    lastUserMessageAt: null,
    status: 'idle',
    capabilities: {
      supportsStreaming: true,
      supportsSessionPersistence: true,
      supportsDynamicModes: true,
      supportsMcpServers: false,
      supportsReasoningStream: true,
      supportsToolInvocations: true,
    },
    currentModeId: 'mode-1',
    availableModes: [{ id: 'mode-1', label: 'Default' }],
    pendingPermissions: [],
    persistence: null,
    title: 'Existing',
    labels: {},
    ...partial,
  } as PaseoAgent;
}

const workspace = {
  id: 'workspace-1',
  projectId: 'project-1',
  projectDisplayName: 'Project',
  projectRootPath: 'C:\\work',
  workspaceDirectory: 'C:\\work',
  projectKind: 'git',
  workspaceKind: 'directory',
  name: 'Project',
  title: null,
  branch: null,
  baseBranch: null,
  status: 'done',
  statusEnteredAt: null,
  activityAt: null,
  archivingAt: null,
  gitRuntime: {},
  githubRuntime: {},
  scripts: [],
} as unknown as PaseoWorkspace;

const providerSnapshot = {
  requestId: 'providers',
  entries: [{
    provider: 'provider-1',
    status: 'ready',
    enabled: true,
    label: 'Provider',
    models: [{
      provider: 'provider-1',
      id: 'model-1',
      label: 'Model',
      isSelectable: true,
      thinkingOptions: [
        { id: 'think-low', label: 'Low' },
        { id: 'think-1', label: 'Think', isDefault: true },
      ],
      defaultThinkingOptionId: 'think-1',
    }],
    modes: [{ id: 'mode-1', label: 'Default' }, { id: 'mode-plan', label: 'Plan' }],
    defaultModeId: 'mode-plan',
  }],
} as never;

/** Synchronous scheduler preserves immediate writes on live updates. */
const synchronousFlush = (callback: () => void): (() => void) => {
  callback();
  return () => {};
};

/** Manual scheduler for checking unchanged state before run(). */
function manualFlush() {
  const pending = new Set<() => void>();
  return {
    schedule: (callback: () => void) => {
      pending.add(callback);
      return () => pending.delete(callback);
    },
    pendingCount: () => pending.size,
    run() {
      const callbacks = [...pending];
      pending.clear();
      for (const callback of callbacks) callback();
    },
  };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
}

function emptyCache(preferences: Record<string, unknown> = {}) {
  return {
    hydrate: vi.fn(async () => ({
      hosts: [] as Host[],
      workspaces: [] as Workspace[],
      providersByHost: {} as Record<string, Provider[]>,
      conversations: [] as Conversation[],
      cursors: {},
      preferences,
    })),
    putHost: vi.fn(async () => undefined),
    putWorkspace: vi.fn(async () => undefined),
    removeWorkspace: vi.fn(async () => undefined),
    putProviders: vi.fn(async () => undefined),
    putConversation: vi.fn(async () => undefined),
    putDirectorySnapshot: vi.fn(async () => undefined),
    putTimelineSnapshot: vi.fn(async () => undefined),
    putTimelineChanges: vi.fn(async () => undefined),
    putPreference: vi.fn(async () => undefined),
    removeConversation: vi.fn(async () => undefined),
    removeHost: vi.fn(async () => undefined),
    readTimeline: vi.fn(async () => [] as TimelineItem[]),
    touchTimeline: vi.fn(async () => undefined),
    evictTimelines: vi.fn(async () => undefined),
    pruneConversations: vi.fn(async () => undefined),
    deleteCursor: vi.fn(async () => undefined),
  } as unknown as TetherCache;
}

function createHarness(options: {
  blockAgentList?: Promise<void>;
  createFails?: boolean;
  preferences?: Record<string, unknown>;
  uploadAttachment?: NonNullable<DataRuntimeDependencies['uploadAttachment']>;
  agents?: PaseoAgent[];
  workspaces?: PaseoWorkspace[];
  providerSnapshot?: () => Promise<unknown>;
  /** Override timeline.refetch by agentId and request options. */
  timelinePage?: (agentId: string, options: Record<string, unknown>) => Record<string, unknown> | Promise<Record<string, unknown>>;
  /** Override live scheduling. Synchronous by default to preserve write timing. */
  scheduleFlush?: NonNullable<DataRuntimeDependencies['scheduleFlush']>;
  /** Override warmup scheduling. By default record tasks until harness.runWarmup(). */
  scheduleTask?: NonNullable<DataRuntimeDependencies['scheduleTask']>;
  /** Override the fixed clock for tests that advance time. */
  now?: () => number;
  /** Whether server_info.features.agentMessageQueue advertises queue support. */
  agentMessageQueue?: boolean;
  agentProfiles?: boolean;
  daemonConfig?: Record<string, unknown>;
  workspacePinning?: boolean;
  workspaceMultiplicity?: boolean;
  permissions?: string[];
} = {}) {
  let poolSnapshot: ConnectionPoolSnapshot = { status: 'ready', hosts: [hostSnapshot] };
  const poolListeners = new Set<() => void>();
  const focusedAgentCalls: { hostId: string | null; agentId: string | null }[] = [];
  const pool = {
    start: vi.fn(async () => undefined),
    getSnapshot: () => poolSnapshot,
    getClient: vi.fn(() => daemonClient),
    setFocusedAgent: vi.fn((hostId: string | null, agentId: string | null) => {
      focusedAgentCalls.push({ hostId, agentId });
    }),
    subscribe: (listener: () => void) => {
      poolListeners.add(listener);
      return () => poolListeners.delete(listener);
    },
  } as unknown as Pick<PaseoConnectionPool, 'start' | 'getSnapshot' | 'getClient' | 'subscribe' | 'setFocusedAgent'>;
  const cache = emptyCache(options.preferences);
  const queueListeners = new Set<() => void>();
  let queueItems: Record<string, unknown>[] = [];
  let withdrawResult: Record<string, unknown> = { withdrawn: false, reason: 'already_dispatching' };
  const queueStore = {
    getSnapshot: () => ({
      status: 'ready',
      data: { items: queueItems, meta: { held: false } },
      hasOlder: false,
      loadingOlder: false,
      error: null,
      pending: new Set<string>(),
    }),
    subscribe: (listener: () => void) => {
      queueListeners.add(listener);
      return () => queueListeners.delete(listener);
    },
    retry: () => undefined,
    loadOlder: async () => undefined,
    read: async () => ({ items: queueItems, held: false }),
    optimistic: () => ({ commit: () => undefined, rollback: () => undefined }),
  };
  const daemonClient = {
    observeEvents: vi.fn(() => ({
      subscribe: ({ snapshot }: { snapshot: () => void }) => { snapshot(); return () => {}; },
      release: vi.fn(async () => undefined),
    })),
    listProviderSubagents: vi.fn(async () => ({ subagents: [] })),
    updateAgent: vi.fn(async () => undefined),
    setAgentModel: vi.fn(async () => undefined),
    setAgentThinkingOption: vi.fn(async () => undefined),
    setAgentMode: vi.fn(async () => undefined),
    cancelAgent: vi.fn(async () => undefined),
    getLastServerInfoMessage: vi.fn(() => ({
      serverId: SERVER_ID,
      hostname: 'desk',
      permissions: options.permissions,
      features: {
        agentMessageQueue: options.agentMessageQueue,
        agentProfiles: options.agentProfiles,
        workspacePinning: options.workspacePinning,
        workspaceMultiplicity: options.workspaceMultiplicity,
      },
    })),
    agentQueue: vi.fn(() => queueStore),
    withdrawAgentQueueItem: vi.fn(async () => withdrawResult),
  };
  const setTitle = vi.fn(async (title: string) => ({ title }));
  const archiveWorkspace = vi.fn(async (workspaceId: string) => ({
    workspaceId, archivedAt: '2025-01-02T00:00:00Z' as string | null, error: null as string | null,
  }));
  const setPinned = vi.fn(async (pinned: boolean) => ({ pinnedAt: pinned ? '2025-01-02T00:00:00Z' : null }));
  const archiveAgent = vi.fn(async () => ({ archivedAt: '2025-01-02T00:00:00.000Z' }));
  const permissionResponse = vi.fn(async () => undefined);
  /** Pending warmup timers mapped from callback to delayMs. */
  const warmupTasks = new Map<() => void, number>();
  const initialAgents = options.agents ?? [agent()];
  const agentSnapshots = new Map<string, PaseoAgent>(initialAgents.map((entry) => [entry.id, entry]));
  const agentDirectoryListeners = new Set<(update: unknown) => void>();
  const handleListeners = new Map<string, Set<(update: unknown) => void>>();
  const timelineListeners = new Map<string, Set<(event: unknown) => void>>();
  const timelineRefetchCalls: { agentId: string; options: Record<string, unknown> }[] = [];
  /** Snapshot fetch count per agent via refresh(). */
  const refreshCalls: string[] = [];
  const timelineReleaseCounts = new Map<string, number>();
  const workspaceListeners = new Set<(update: unknown) => void>();
  const providerListeners = new Set<(snapshot: unknown) => void>();
  const createCalls: Record<string, unknown>[] = [];
  const workspaceCreateCalls: { workspaceId: string; options: Record<string, unknown> }[] = [];
  const sends: { agentId: string; text: string; options: Record<string, unknown> }[] = [];
  let createFails = options.createFails ?? false;
  let agentListCalls = 0;

  const makeHandle = (input: string | PaseoAgent) => {
    const id = typeof input === 'string' ? input : input.id;
    let current: PaseoAgent | null = typeof input === 'string' ? agentSnapshots.get(id) ?? null : input;
    const timelineSet = timelineListeners.get(id) ?? new Set<(event: unknown) => void>();
    timelineListeners.set(id, timelineSet);
    const localHandleListeners = handleListeners.get(id) ?? new Set<(update: unknown) => void>();
    handleListeners.set(id, localHandleListeners);
    const unsubscribe = (() => timelineSet.clear()) as (() => void) & { release: () => Promise<void>; ready: Promise<void> };
    unsubscribe.release = async () => {
      timelineReleaseCounts.set(id, (timelineReleaseCounts.get(id) ?? 0) + 1);
      timelineSet.clear();
    };
    unsubscribe.ready = Promise.resolve();
    return {
      id,
      current: () => current,
      refresh: async () => {
        refreshCalls.push(id);
        const latest = agentSnapshots.get(id) ?? current;
        current = latest;
        return { agent: latest, project: null };
      },
      subscribe: (listener: (update: unknown) => void) => {
        localHandleListeners.add(listener);
        return () => localHandleListeners.delete(listener);
      },
      timeline: {
        refetch: async (refetchOptions: Record<string, unknown> = {}) => {
          timelineRefetchCalls.push({ agentId: id, options: refetchOptions });
          if (options.timelinePage) return options.timelinePage(id, refetchOptions);
          const seq = (refetchOptions.cursor as { seq?: number } | undefined)?.seq ?? 0;
          return {
            epoch: 'epoch-1',
            entries: [],
            window: { minSeq: 0, maxSeq: seq, nextSeq: seq + 1 },
            hasOlder: false,
            hasNewer: false,
            reset: false,
            staleCursor: false,
            gap: false,
          };
        },
        subscribe: (listener: (event: unknown) => void) => {
          timelineSet.add(listener);
          return unsubscribe;
        },
      },
      send: async (text: string, sendOptions: Record<string, unknown> = {}) => {
        sends.push({ agentId: id, text, options: sendOptions });
      },
      archive: archiveAgent,
      respondToPermission: permissionResponse,
    } as unknown as ReturnType<PaseoApi['agents']['ref']>;
  };

  const createAgentHandle = async (createOptions: Record<string, unknown>) => {
    createCalls.push(createOptions);
    if (createFails) throw new Error('create_failed');
    const created = agent(CREATED_ID, {
      title: String(createOptions.title ?? 'New'),
      status: 'idle',
    });
    agentSnapshots.set(created.id, created);
    return makeHandle(created);
  };

  const getConfig = vi.fn(async () => ({ config: options.daemonConfig ?? {} }));
  const configListeners = new Set<() => void>();
  const releaseConfig = vi.fn(async () => undefined);
  const observeEvents = vi.fn(() => ({
    subscribe: ({ update }: { update: () => void }) => {
      configListeners.add(update);
      return () => configListeners.delete(update);
    },
    release: releaseConfig,
  }));
  const api = {
    config: { get: getConfig },
    observeEvents,
    dispose: vi.fn(async () => undefined),
    workspaces: {
      subscribe: (listener: (update: unknown) => void) => {
        workspaceListeners.add(listener);
        return () => workspaceListeners.delete(listener);
      },
      list: vi.fn(async () => ({ entries: options.workspaces ?? [workspace], pageInfo: { hasMore: false, nextCursor: null } })),
      ref: (target: string | { id: string }) => {
        const workspaceId = typeof target === 'string' ? target : target.id;
        return {
          id: workspaceId,
          setPinned,
          setTitle,
          archive: () => archiveWorkspace(workspaceId),
          current: () => null,
          refresh: async () => (options.workspaces ?? [workspace]).find((entry) => entry.id === workspaceId) ?? null,
          agents: {
            create: (createOptions: Record<string, unknown>) => {
              workspaceCreateCalls.push({ workspaceId, options: createOptions });
              return createAgentHandle(createOptions);
            },
          },
        };
      },
    },
    agents: {
      subscribe: (listener: (update: unknown) => void) => {
        agentDirectoryListeners.add(listener);
        return () => agentDirectoryListeners.delete(listener);
      },
      list: vi.fn(async () => {
        agentListCalls += 1;
        const entries = [...agentSnapshots.values()].map((entry) => ({ agent: entry }));
        if (options.blockAgentList && agentListCalls === 1) await options.blockAgentList;
        return {
          entries,
          pageInfo: { hasMore: false, nextCursor: null },
        };
      }),
      ref: vi.fn(makeHandle),
      create: vi.fn((createOptions: Record<string, unknown>) => createAgentHandle(createOptions)),
    },
    providers: {
      subscribe: (listener: (snapshot: unknown) => void) => {
        providerListeners.add(listener);
        return () => providerListeners.delete(listener);
      },
      snapshot: vi.fn(() => options.providerSnapshot?.() ?? Promise.resolve(providerSnapshot)),
    },
  } as unknown as PaseoApi;

  const runtime = new PaseoDataRuntime({
    pool,
    openCache: async () => cache,
    createApi: () => api,
    ...(options.uploadAttachment ? { uploadAttachment: options.uploadAttachment } : {}),
    scheduleFlush: options.scheduleFlush ?? synchronousFlush,
    scheduleTask: options.scheduleTask ?? ((callback, delayMs) => {
      warmupTasks.set(callback, delayMs);
      return () => warmupTasks.delete(callback);
    }),
    now: options.now ?? (() => Date.parse('2025-01-02T00:00:00.000Z')),
    uuid: () => '33333333-3333-4333-8333-333333333333',
  });

  return {
    runtime,
    pool,
    cache,
    api,
    daemonClient,
    getConfig,
    observeEvents,
    configListeners,
    releaseConfig,
    setPinned,
    setTitle,
    archiveWorkspace,
    archiveAgent,
    permissionResponse,
    createCalls,
    workspaceCreateCalls,
    sends,
    agentSnapshots,
    focusedAgentCalls,
    timelineListeners,
    timelineRefetchCalls,
    refreshCalls,
    timelineReleaseCounts,
    handleListeners,
    workspaceListeners,
    providerListeners,
    agentDirectoryListeners,
    setCreateFails(value: boolean) {
      createFails = value;
    },
    setPoolSnapshot(snapshot: ConnectionPoolSnapshot) {
      poolSnapshot = snapshot;
      for (const listener of poolListeners) listener();
    },
    /** Run pending warmup tasks manually under the default scheduler. */
    runWarmup() {
      const tasks = [...warmupTasks.keys()];
      warmupTasks.clear();
      for (const task of tasks) task();
    },
    warmupDelays(): number[] {
      return [...warmupTasks.values()];
    },
    emitTimeline(id: string, event: Record<string, unknown>) {
      for (const listener of timelineListeners.get(id) ?? []) listener(event);
    },
    emitAgentUpdate(agentValue: PaseoAgent) {
      agentSnapshots.set(agentValue.id, agentValue);
      const update = { kind: 'upsert', agent: agentValue };
      for (const listener of agentDirectoryListeners) listener(update);
      for (const listener of handleListeners.get(agentValue.id) ?? []) listener(update);
    },
    emitWorkspaceUpdate(update: unknown) {
      for (const listener of workspaceListeners) listener(update);
    },
    emitProviderSnapshot(snapshot: unknown) {
      for (const listener of providerListeners) listener(snapshot);
    },
    /** Push a new server queue snapshot. */
    emitQueue(items: Record<string, unknown>[]) {
      queueItems = items;
      for (const listener of queueListeners) listener();
    },
    queueListenerCount: () => queueListeners.size,
    /** Result for the next withdrawAgentQueueItem call. */
    setWithdrawResult(result: Record<string, unknown>) {
      withdrawResult = result;
    },
  };
}

async function openConversation(harness: ReturnType<typeof createHarness>, id = AGENT_ID): Promise<void> {
  useApp.getState().open(id);
  await vi.waitFor(() => expect(harness.timelineListeners.get(id)?.size).toBe(1));
  await vi.waitFor(() => expect(harness.timelineRefetchCalls.some((call) => call.agentId === id)).toBe(true));
}

/** Lets pending async timeline work (fetch -> merge -> queue write) finish. */
async function settle(): Promise<void> {
  for (let tick = 0; tick < 10; tick += 1) await Promise.resolve();
}

function resetStore(): void {
  useApp.setState({
    hosts: [],
    workspaces: [],
    conversations: {},
    providersByHost: {},
    profilesByHost: {},
    draftLaunch: undefined,
    hostId: '',
    workspaceByHost: {},
    activeId: null,
    queues: {},
    timelineErrors: {},
    draftConfig: { provider: '', modelId: '', thinkingId: '', modeId: '' },
    cachedConfigByHost: {},
    settings: { theme: 'system', haptics: true, language: 'system', sendBehavior: 'queue', quotaDisplay: 'used' },
  });
}

describe('workspace directory operations', () => {
  beforeEach(() => resetStore());
  afterEach(() => resetStore());

  const created = { ...workspace, id: 'workspace-2', name: 'Mobile', workspaceDirectory: '/work/mobile' };
  function setup(permissions?: string[], workspaceMultiplicity = true, projectList = true) {
    const harness = createHarness({ workspaceMultiplicity, permissions });
    const info = harness.daemonClient.getLastServerInfoMessage();
    Object.assign(info.features, { projectList });
    harness.daemonClient.getLastServerInfoMessage.mockReturnValue(info);
    const handle = { id: created.id, current: () => created };
    const open = vi.fn(async () => handle);
    const create = vi.fn(async () => handle);
    const list = vi.fn(async () => ({ projects: [
      { projectRootPath: '/work', projectDisplayName: 'Work', projectCustomName: 'Desk' },
    ] }));
    const suggest = vi.fn(async () => ({ directories: ['/work', '/work/mobile'], error: null as string | null }));
    Object.assign(harness.api.workspaces, { open, create });
    Object.assign(harness.api, { projects: { list } });
    Object.assign(harness.daemonClient, { getDirectorySuggestions: suggest });
    return { ...harness, open, create, list, suggest, handle };
  }

  it('opens a directory and merges its workspace into the store and cache', async () => {
    const h = setup(['workspace.manage']);
    await h.runtime.start();
    expect(await h.runtime.openWorkspace(SERVER_ID, '  /work/mobile  ')).toBe(created.id);
    expect(h.open).toHaveBeenCalledWith({ cwd: '/work/mobile' });
    expect(h.create).not.toHaveBeenCalled();
    const expected = expect.objectContaining({ hostId: SERVER_ID, id: created.id, path: '/work/mobile' });
    expect(useApp.getState().workspaces).toContainEqual(expected);
    expect(h.cache.putWorkspace).toHaveBeenCalledWith(expected);
    await h.runtime.stop();
  });

  it('creates a directory workspace with a trimmed title and reuses the supplied key on retry', async () => {
    const h = setup();
    await h.runtime.start();
    h.create.mockRejectedValueOnce(new Error('DAEMON_CONNECTION_LOST'));
    const submit = () => h.runtime.createWorkspace(SERVER_ID, '/work/mobile', 'attempt-1', ' Mobile ');
    await expect(submit()).rejects.toMatchObject({ code: 'host_offline' });
    expect(await submit()).toBe(created.id);
    for (const index of [1, 2]) {
      expect(h.create).toHaveBeenNthCalledWith(index, {
        source: { kind: 'directory', path: '/work/mobile' }, title: 'Mobile', idempotencyKey: 'attempt-1',
      });
    }
    expect(h.open).not.toHaveBeenCalled();
    expect(useApp.getState().workspaces.find((w) => w.id === created.id)?.name).toBe('Mobile');
    expect(h.cache.putWorkspace).toHaveBeenCalledWith(expect.objectContaining({ id: created.id, name: 'Mobile' }));
    await h.runtime.stop();
  });

  it('keeps a newer subscription result and omits an empty title', async () => {
    const h = setup(['workspace.manage']);
    await h.runtime.start();
    const pending = h.runtime.createWorkspace(SERVER_ID, '/work/mobile', 'attempt-2', '  ');
    h.emitWorkspaceUpdate({ kind: 'upsert', workspace: { ...created, name: 'Newer' } });
    expect(await pending).toBe(created.id);
    expect(h.create).toHaveBeenCalledWith({ source: { kind: 'directory', path: '/work/mobile' }, idempotencyKey: 'attempt-2' });
    expect(useApp.getState().workspaces.filter((w) => w.id === created.id)).toEqual([expect.objectContaining({ name: 'Newer' })]);
    expect(h.cache.putWorkspace).toHaveBeenCalledTimes(1);
    expect(h.cache.putWorkspace).toHaveBeenCalledWith(expect.objectContaining({ name: 'Newer' }));
    await h.runtime.stop();
  });

  it('does not resurrect a workspace removed while opening it', async () => {
    const h = setup();
    await h.runtime.start();
    const pending = h.runtime.openWorkspace(SERVER_ID, '/work/mobile');
    h.emitWorkspaceUpdate({ kind: 'remove', id: created.id });
    await expect(pending).rejects.toMatchObject({ code: 'workspace_failed' });
    expect(h.cache.putWorkspace).not.toHaveBeenCalled();
    expect(useApp.getState().workspaces.some((w) => w.id === created.id)).toBe(false);
    await h.runtime.stop();
  });

  it.each([
    { permissions: ['hub.execute'], feature: true, code: 'workspace_permission_denied' },
    { permissions: ['workspace.read'], feature: true, code: 'workspace_permission_denied' },
    { permissions: [], feature: true, code: 'workspace_permission_denied' },
    { permissions: ['workspace.manage'], feature: false, code: 'workspace_unsupported' },
  ])('gates both operations for $permissions and multiplicity=$feature', async ({ permissions, feature, code }) => {
    const h = setup(permissions, feature);
    await h.runtime.start();
    expect(h.runtime.workspaceAccess(SERVER_ID).open).toBe(false);
    await expect(h.runtime.openWorkspace(SERVER_ID, '/work')).rejects.toMatchObject({ code });
    await expect(h.runtime.createWorkspace(SERVER_ID, '/work', 'key')).rejects.toMatchObject({ code });
    expect(h.open).not.toHaveBeenCalled();
    expect(h.create).not.toHaveBeenCalled();
    await h.runtime.stop();
  });

  it('lists projects and searches directories from home without a workspace cwd', async () => {
    const h = setup(['workspace.manage', 'workspace.read']);
    await h.runtime.start();
    expect(await h.runtime.listProjects(SERVER_ID)).toEqual([{ name: 'Desk', path: '/work' }]);
    expect(await h.runtime.suggestDirectories(SERVER_ID, '  work  ')).toEqual([{ path: '/work' }, { path: '/work/mobile' }]);
    expect(h.suggest).toHaveBeenCalledWith({ query: 'work', includeFiles: false, includeDirectories: true, limit: 20 });
    h.suggest.mockResolvedValueOnce({ directories: [], error: 'EACCES' });
    await expect(h.runtime.suggestDirectories(SERVER_ID, 'other')).rejects.toMatchObject({ code: 'workspace_permission_denied' });
    await h.runtime.stop();
  });

  it.each([
    { permissions: ['workspace.manage'], feature: true, projects: false },
    { permissions: ['workspace.manage', 'hub.execute'], feature: true, projects: true },
    { permissions: ['workspace.manage', 'hub.execute'], feature: false, projects: false },
  ])('respects discovery permissions and projectList=$feature for $permissions', async ({ permissions, feature, projects }) => {
    const h = setup(permissions, true, feature);
    await h.runtime.start();
    expect(h.runtime.workspaceAccess(SERVER_ID)).toEqual({ open: true, projects, suggestions: false });
    await h.runtime.listProjects(SERVER_ID);
    expect(h.list).toHaveBeenCalledTimes(projects ? 1 : 0);
    expect(await h.runtime.suggestDirectories(SERVER_ID, 'work')).toEqual([]);
    expect(h.suggest).not.toHaveBeenCalled();
    await h.runtime.stop();
  });

  it('rejects relative paths and stale responses after disconnecting', async () => {
    const h = setup();
    await h.runtime.start();
    await expect(h.runtime.openWorkspace(SERVER_ID, 'relative')).rejects.toMatchObject({ code: 'invalid_workspace_path' });
    expect(h.open).not.toHaveBeenCalled();
    const pending = h.runtime.openWorkspace(SERVER_ID, '/work/mobile');
    useApp.getState().setHostOnline(SERVER_ID, false);
    await expect(pending).rejects.toMatchObject({ code: 'host_offline' });
    await expect(h.runtime.createWorkspace(SERVER_ID, '/work', 'key')).rejects.toMatchObject({ code: 'host_offline' });
    expect(h.create).not.toHaveBeenCalled();
    expect(h.cache.putWorkspace).not.toHaveBeenCalled();
    await h.runtime.stop();
  });

  it.each([
    [new Error('Directory not found: /missing'), 'directory_not_found'],
    [{ code: 'access_denied' }, 'workspace_permission_denied'],
    [new Error('Unexpected error'), 'workspace_failed'],
  ])('maps SDK failures to stable codes for open and create (%s)', async (error, code) => {
    const h = setup();
    await h.runtime.start();
    h.open.mockRejectedValueOnce(error);
    h.create.mockRejectedValueOnce(error);
    await expect(h.runtime.openWorkspace(SERVER_ID, '/missing')).rejects.toMatchObject({ code, message: code });
    await expect(h.runtime.createWorkspace(SERVER_ID, '/missing', 'key')).rejects.toMatchObject({ code, message: code });
    expect(h.cache.putWorkspace).not.toHaveBeenCalled();
    await h.runtime.stop();
  });
});

describe('PaseoDataRuntime integration', () => {
  beforeEach(() => resetStore());
  afterEach(() => resetStore());

  it('coalesces concurrent permission responses and releases the lock after failure', async () => {
    const harness = createHarness();
    await harness.runtime.start();

    let rejectResponse!: (error: Error) => void;
    const rejectedResponse = new Promise<undefined>((_, reject) => { rejectResponse = reject; });
    vi.mocked(harness.permissionResponse).mockReturnValueOnce(rejectedResponse);
    const first = harness.runtime.respondToPermission(AGENT_ID, 'permission-1', { behavior: 'allow' });
    const duplicate = harness.runtime.respondToPermission(AGENT_ID, 'permission-1', { behavior: 'deny' });
    expect(harness.permissionResponse).toHaveBeenCalledTimes(1);
    expect(harness.permissionResponse).toHaveBeenCalledWith({
      requestId: 'permission-1',
      response: { behavior: 'allow' },
    });

    const firstResults = Promise.allSettled([first, duplicate]);
    rejectResponse(new Error('host_offline'));
    expect((await firstResults).map((result) => result.status)).toEqual(['rejected', 'rejected']);

    vi.mocked(harness.permissionResponse).mockResolvedValueOnce(undefined);
    await harness.runtime.respondToPermission(AGENT_ID, 'permission-1', { behavior: 'allow' });
    expect(harness.permissionResponse).toHaveBeenCalledTimes(2);
    await harness.runtime.stop();
  });

  it('skips config reads and subscriptions without agentProfiles support', async () => {
    const harness = createHarness({ agentProfiles: false });
    await harness.runtime.start();
    await harness.runtime.loadProfiles(SERVER_ID);
    expect(harness.getConfig).not.toHaveBeenCalled();
    expect(harness.observeEvents).not.toHaveBeenCalled();
    await harness.runtime.stop();
  });

  it('projects only profiles, refreshes on config changes, and retains them on read failure', async () => {
    const profile = { id: 'review', name: 'Review', provider: 'provider-1' };
    const harness = createHarness({ agentProfiles: true, daemonConfig: { agentProfiles: [profile], unrelated: 'omit' } });
    await harness.runtime.start();
    expect(harness.getConfig).toHaveBeenCalledTimes(1);
    expect(harness.observeEvents).toHaveBeenCalledWith(['status.daemon_config_changed']);
    expect(useApp.getState().profilesByHost).toEqual({ [SERVER_ID]: [profile] });
    harness.getConfig.mockRejectedValueOnce(new Error('offline'));
    await harness.runtime.loadProfiles(SERVER_ID);
    expect(useApp.getState().profilesByHost[SERVER_ID]).toEqual([profile]);
    harness.getConfig.mockResolvedValueOnce({ config: {} });
    for (const update of harness.configListeners) update();
    await settle();
    expect(useApp.getState().profilesByHost[SERVER_ID]).toEqual([]);
    await harness.runtime.stop();
    expect(harness.releaseConfig).toHaveBeenCalledTimes(1);
    expect(harness.configListeners.size).toBe(0);
  });

  it('sends profile options and prompt on creation only, preserving manual model settings', async () => {
    const harness = createHarness();
    await harness.runtime.start();
    const state = useApp.getState();
    const launch = { options: { fast: true }, systemPrompt: 'Review changes' };
    state.setDraftConfig({ provider: 'provider-1', modelId: 'model-1', modeId: 'mode-1', thinkingId: 'think-1' }, launch);
    state.setDraftConfig({ thinkingId: 'think-low' });
    expect(useApp.getState().cachedConfigByHost[SERVER_ID]).toEqual({
      provider: 'provider-1', modelId: 'model-1', modeId: 'mode-1', thinkingId: 'think-low',
    });
    const draftId = state.createConversation('Review');
    await harness.runtime.send(draftId, 'hello');
    expect(harness.workspaceCreateCalls[0].options.config).toEqual({
      provider: 'provider-1/model-1', modeId: 'mode-1', thinkingOptionId: 'think-low', ...launch,
    });
    expect(useApp.getState().conversations[CREATED_ID].launch).toBeUndefined();
    expect(useApp.getState().draftLaunch).toBeUndefined();
    await harness.runtime.stop();
  });

  it('restores per-host defaults using protocol defaults before the first option', async () => {
    const harness = createHarness({ preferences: {
      'config:host-1': { provider: 'provider-1', modelId: 'model-1', thinkingId: 'other-only', modeId: 'removed-mode' },
    } });
    await harness.runtime.start();
    expect(useApp.getState().draftConfig).toEqual({
      provider: 'provider-1',
      modelId: 'model-1',
      thinkingId: 'think-1',
      modeId: 'mode-plan',
    });
    await harness.runtime.stop();
  });

  it('subscribes to full directory snapshots without opening per-agent handles', async () => {
    const harness = createHarness();
    await harness.runtime.start();

    expect(harness.workspaceListeners.size).toBe(1);
    expect(harness.agentDirectoryListeners.size).toBe(1);
    expect(harness.providerListeners.size).toBe(1);
    expect(harness.handleListeners.get(AGENT_ID)?.size ?? 0).toBe(0);
    expect(harness.timelineListeners.get(AGENT_ID)?.size ?? 0).toBe(0);

    harness.emitAgentUpdate(agent(AGENT_ID, {
      model: 'model-next',
      effectiveThinkingOptionId: 'think-next',
      currentModeId: 'mode-next',
      status: 'idle',
    }));
    expect(useApp.getState().conversations[AGENT_ID]?.config).toMatchObject({
      modelId: 'model-next',
      thinkingId: 'think-next',
      modeId: 'mode-next',
    });
    await harness.runtime.stop();
  });

  it('applies workspace/provider directory updates and removes conversations with a deleted workspace', async () => {
    const harness = createHarness();
    await harness.runtime.start();
    const updatedWorkspace = { ...workspace, name: 'Renamed workspace', workspaceDirectory: 'D:\\renamed' };
    for (const listener of harness.workspaceListeners) listener({ kind: 'upsert', workspace: updatedWorkspace });
    expect(useApp.getState().workspaces.find((entry) => entry.id === 'workspace-1')).toMatchObject({ name: 'Renamed workspace', path: 'D:\\renamed' });

    const nextProviders = {
      entries: [{
        provider: 'provider-1',
        status: 'ready',
        enabled: true,
        label: 'Updated provider',
        models: [{ provider: 'provider-1', id: 'model-1', label: 'Model' }],
        modes: [{ id: 'mode-1', label: 'Default' }],
      }],
    };
    for (const listener of harness.providerListeners) listener(nextProviders);
    expect(useApp.getState().providersByHost[SERVER_ID]?.[0]?.name).toBe('Updated provider');

    for (const listener of harness.workspaceListeners) listener({ kind: 'remove', id: 'workspace-1' });
    expect(harness.cache.removeWorkspace).toHaveBeenCalledWith('workspace-1');
    expect(useApp.getState().conversations[AGENT_ID]).toBeUndefined();
    await harness.runtime.stop();
  });

  it('applies pin and unpin responses to the workspace and cache without waiting for a subscription', async () => {
    const harness = createHarness({ workspacePinning: true });
    await harness.runtime.start();
    expect(harness.runtime.supportsWorkspacePinning(SERVER_ID)).toBe(true);
    for (const pinned of [true, false]) {
      await harness.runtime.setWorkspacePinned(SERVER_ID, workspace.id, pinned);
      expect(harness.setPinned).toHaveBeenLastCalledWith(pinned);
      const pinnedAt = pinned ? '2025-01-02T00:00:00Z' : null;
      expect(useApp.getState().workspaces[0]?.pinnedAt).toBe(pinnedAt);
      expect(harness.cache.putWorkspace).toHaveBeenLastCalledWith(expect.objectContaining({ id: workspace.id, pinnedAt }));
    }
    await harness.runtime.stop();
  });

  it('keeps workspace pins read-only without the server capability', async () => {
    const harness = createHarness();
    await harness.runtime.start();
    expect(harness.runtime.supportsWorkspacePinning(SERVER_ID)).toBe(false);
    await harness.runtime.setWorkspacePinned(SERVER_ID, workspace.id, true);
    expect(harness.setPinned).not.toHaveBeenCalled();
    await harness.runtime.stop();
  });

  it('keeps newer subscription updates when a pin response arrives late', async () => {
    const harness = createHarness({ workspacePinning: true });
    await harness.runtime.start();
    const pending = harness.runtime.setWorkspacePinned(SERVER_ID, workspace.id, true);
    const pinnedAt = '2025-01-03T00:00:00Z';
    harness.emitWorkspaceUpdate({ kind: 'upsert', workspace: { ...workspace, pinnedAt } });
    await pending;
    expect(useApp.getState().workspaces[0]?.pinnedAt).toBe(pinnedAt);
    await harness.runtime.stop();
  });

  it('renames the workspace with the resolved title and persists its display name', async () => {
    const harness = createHarness({ workspaceMultiplicity: true, permissions: ['workspace.manage'] });
    await harness.runtime.start();
    harness.setTitle.mockResolvedValueOnce({ title: 'Resolved' });
    await harness.runtime.renameWorkspace(SERVER_ID, workspace.id, '  Requested  ');
    expect(harness.setTitle).toHaveBeenCalledWith('Requested');
    expect(useApp.getState().workspaces[0]?.name).toBe('Resolved');
    expect(harness.cache.putWorkspace).toHaveBeenCalledWith(expect.objectContaining({ name: 'Resolved' }));
    await harness.runtime.stop();
  });

  it('preserves a newer subscribed title when a rename response arrives late', async () => {
    const harness = createHarness({ workspaceMultiplicity: true });
    await harness.runtime.start();
    const pending = harness.runtime.renameWorkspace(SERVER_ID, workspace.id, 'Older');
    harness.emitWorkspaceUpdate({ kind: 'upsert', workspace: { ...workspace, title: 'Newer', name: 'Newer' } });
    await pending;
    expect(useApp.getState().workspaces[0]?.name).toBe('Newer');
    expect(harness.cache.putWorkspace).toHaveBeenCalledTimes(1);
    await harness.runtime.stop();
  });

  it.each([{}, { workspaceMultiplicity: true, permissions: ['workspace.read'] }])('does not manage unsupported workspaces %j', async (options) => {
    const harness = createHarness(options);
    await harness.runtime.start();
    expect(harness.runtime.supportsWorkspaceManagement(SERVER_ID)).toBe(false);
    await expect(harness.runtime.renameWorkspace(SERVER_ID, workspace.id, 'Test')).rejects.toThrow('workspace_management_unsupported');
    await expect(harness.runtime.archiveWorkspace(SERVER_ID, workspace.id)).rejects.toThrow('workspace_management_unsupported');
    expect(harness.setTitle).not.toHaveBeenCalled();
    expect(harness.archiveWorkspace).not.toHaveBeenCalled();
    await harness.runtime.stop();
  });

  it('checks connection state again before changing a workspace', async () => {
    const harness = createHarness({ workspaceMultiplicity: true, workspacePinning: true });
    await harness.runtime.start();
    useApp.getState().setHostOnline(SERVER_ID, false);
    await expect(harness.runtime.setWorkspacePinned(SERVER_ID, workspace.id, true)).rejects.toThrow('host_offline');
    await expect(harness.runtime.renameWorkspace(SERVER_ID, workspace.id, 'Test')).rejects.toThrow('host_offline');
    await expect(harness.runtime.archiveWorkspace(SERVER_ID, workspace.id)).rejects.toThrow('host_offline');
    expect(harness.setPinned).not.toHaveBeenCalled();
    expect(harness.setTitle).not.toHaveBeenCalled();
    expect(harness.archiveWorkspace).not.toHaveBeenCalled();
    await harness.runtime.stop();
  });

  it('keeps the active chat and selection when archiving another workspace', async () => {
    const harness = createHarness({ workspaceMultiplicity: true, workspaces: [workspace, { ...workspace, id: 'other' }] });
    await harness.runtime.start();
    useApp.getState().open(AGENT_ID);
    await harness.runtime.archiveWorkspace(SERVER_ID, 'other');
    expect(useApp.getState().activeId).toBe(AGENT_ID);
    expect(useApp.getState().workspaceByHost[SERVER_ID]).toBe(workspace.id);
    expect(harness.cache.removeWorkspace).toHaveBeenCalledWith('other');
    await harness.runtime.stop();
  });

  it('archives the selected workspace and saves the first remaining workspace in pin order', async () => {
    const harness = createHarness({
      workspaceMultiplicity: true,
      workspaces: [workspace, { ...workspace, id: 'other' }, { ...workspace, id: 'pinned', pinnedAt: '2025-01-02T00:00:00Z' }],
    });
    await harness.runtime.start();
    useApp.getState().setContext(SERVER_ID, workspace.id);
    useApp.getState().open(AGENT_ID);
    await harness.runtime.archiveWorkspace(SERVER_ID, workspace.id);
    expect(harness.archiveWorkspace).toHaveBeenCalledWith(workspace.id);
    expect(harness.cache.removeWorkspace).toHaveBeenCalledWith(workspace.id);
    expect(harness.cache.putPreference).toHaveBeenCalledWith('workspace:host-1', 'pinned');
    expect(useApp.getState().workspaceByHost[SERVER_ID]).toBe('pinned');
    expect(useApp.getState().activeId).toBeNull();
    expect(useApp.getState().conversations[AGENT_ID]).toBeUndefined();
    await harness.runtime.stop();
  });

  it('clears the last workspace from store and cache even when the subscription arrives first', async () => {
    const harness = createHarness({ workspaceMultiplicity: true });
    await harness.runtime.start();
    const pending = harness.runtime.archiveWorkspace(SERVER_ID, workspace.id);
    harness.emitWorkspaceUpdate({ kind: 'remove', id: workspace.id });
    await pending;
    expect(useApp.getState().workspaces).toEqual([]);
    expect(useApp.getState().workspaceByHost[SERVER_ID]).toBe('');
    expect(harness.cache.putPreference).toHaveBeenCalledWith('workspace:host-1', '');
    expect(harness.cache.removeWorkspace).toHaveBeenCalledTimes(1);
    await harness.runtime.stop();
  });

  it('does not remove a restored workspace on a late archive response', async () => {
    const harness = createHarness({ workspaceMultiplicity: true });
    await harness.runtime.start();
    const pending = harness.runtime.archiveWorkspace(SERVER_ID, workspace.id);
    harness.emitWorkspaceUpdate({ kind: 'remove', id: workspace.id });
    harness.emitWorkspaceUpdate({ kind: 'upsert', workspace: { ...workspace, name: 'Restored' } });
    await pending;
    expect(useApp.getState().workspaces[0]?.name).toBe('Restored');
    expect(useApp.getState().workspaceByHost[SERVER_ID]).toBe(workspace.id);
    await harness.runtime.stop();
  });

  it('does not remove a workspace on an archive error payload', async () => {
    const harness = createHarness({ workspaceMultiplicity: true });
    await harness.runtime.start();
    harness.archiveWorkspace.mockResolvedValueOnce({ workspaceId: workspace.id, archivedAt: null, error: 'canceled' });
    await expect(harness.runtime.archiveWorkspace(SERVER_ID, workspace.id)).rejects.toThrow('workspace_archive_failed');
    expect(useApp.getState().workspaceByHost[SERVER_ID]).toBe(workspace.id);
    expect(harness.cache.removeWorkspace).not.toHaveBeenCalled();
    await harness.runtime.stop();
  });

  it('persists only the changed workspace on a directory update', async () => {
    const harness = createHarness({ workspaces: [workspace, { ...workspace, id: 'workspace-2', name: 'Second' }] });
    await harness.runtime.start();
    vi.mocked(harness.cache.putWorkspace).mockClear();

    harness.emitWorkspaceUpdate({ kind: 'upsert', workspace: { ...workspace, name: 'Renamed' } });
    await vi.waitFor(() => expect(harness.cache.putWorkspace).toHaveBeenCalled());
    expect(harness.cache.putWorkspace).toHaveBeenCalledTimes(1);
    expect(harness.cache.putWorkspace).toHaveBeenCalledWith(expect.objectContaining({ id: 'workspace-1', name: 'Renamed' }));
    await harness.runtime.stop();
  });

  it('removes per-host cache and credentials-facing UI data when a host leaves the pool', async () => {
    const harness = createHarness();
    await harness.runtime.start();
    harness.setPoolSnapshot({ status: 'ready', hosts: [] });
    await vi.waitFor(() => expect(harness.cache.removeHost).toHaveBeenCalledWith(SERVER_ID));
    expect(useApp.getState().hosts).toHaveLength(0);
    expect(useApp.getState().conversations[AGENT_ID]).toBeUndefined();
    await harness.runtime.stop();
  });

  it('cleans cached host data even when the deleted offline host has no live runtime handle', async () => {
    const harness = createHarness();
    const cachedHost: Host = { id: SERVER_ID, name: 'Desk', platform: 'windows', online: false, relay: 'relay.test' };
    vi.mocked(harness.cache.hydrate).mockResolvedValue({
      hosts: [cachedHost],
      workspaces: [{ id: 'workspace-1', hostId: SERVER_ID, name: 'Project', path: 'C:\\work' }],
      providersByHost: {},
      conversations: [],
      cursors: {},
      preferences: {},
    });
    harness.setPoolSnapshot({ status: 'ready', hosts: [] });
    await harness.runtime.start();
    await vi.waitFor(() => expect(harness.cache.removeHost).toHaveBeenCalledWith(SERVER_ID));
    expect(useApp.getState().hosts).toHaveLength(0);
    expect(useApp.getState().workspaces).toHaveLength(0);
    await harness.runtime.stop();
  });

  it('coalesces live deltas and persists only changed rows until an explicit snapshot', async () => {
    vi.useFakeTimers();
    try {
      const harness = createHarness();
      await harness.runtime.start();
      await harness.runtime.stop();
      await harness.runtime.start();
      await vi.advanceTimersByTimeAsync(250);
      vi.mocked(harness.cache.putTimelineSnapshot).mockClear();
      vi.mocked(harness.cache.putTimelineChanges).mockClear();
      useApp.getState().open(AGENT_ID);
      // Opening a conversation loads its tail page once; that snapshot write is not what this test covers.
      await settle();
      await vi.advanceTimersByTimeAsync(250);
      vi.mocked(harness.cache.putTimelineSnapshot).mockClear();
      vi.mocked(harness.cache.putTimelineChanges).mockClear();

      harness.emitTimeline(AGENT_ID, {
        agentId: AGENT_ID,
        timestamp: '2025-01-02T00:00:01.000Z',
        epoch: 'epoch-1',
        seq: 1,
        event: { type: 'timeline', provider: 'provider-1', item: { type: 'assistant_message', messageId: 'live-1', text: 'first' } },
      });
      harness.emitTimeline(AGENT_ID, {
        agentId: AGENT_ID,
        timestamp: '2025-01-02T00:00:01.200Z',
        epoch: 'epoch-1',
        seq: 2,
        event: { type: 'timeline', provider: 'provider-1', item: { type: 'assistant_message', messageId: 'live-2', text: 'second' } },
      });
      expect(harness.cache.putTimelineChanges).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(250);
      // Streaming sessions require explicit flushes because hasStreamingItems suppresses timed writes.
      expect(harness.cache.putTimelineChanges).not.toHaveBeenCalled();
      harness.runtime.setAppFocused(false);
      await vi.waitFor(() => expect(harness.cache.putTimelineChanges).toHaveBeenCalledOnce());
      expect(harness.cache.putTimelineChanges).toHaveBeenCalledWith(
        AGENT_ID,
        expect.arrayContaining([expect.objectContaining({ id: 'live-1' }), expect.objectContaining({ id: 'live-2' })]),
        expect.objectContaining({ minSeq: 1, maxSeq: 2 }),
      );
      expect(harness.cache.putTimelineSnapshot).not.toHaveBeenCalled();
      await harness.runtime.stop();
    } finally {
      vi.useRealTimers();
    }
  });

  it('shows a live compaction as one running row that the completed event takes over', async () => {
    const harness = createHarness();
    await harness.runtime.start();
    await openConversation(harness);

    harness.emitTimeline(AGENT_ID, {
      agentId: AGENT_ID,
      timestamp: '2025-01-02T00:00:00.500Z',
      epoch: 'epoch-1',
      seq: 1,
      event: { type: 'timeline', provider: 'provider-1', item: { type: 'compaction', status: 'loading' } },
    });
    const running = useApp.getState().conversations[AGENT_ID]!.items.filter((item) => item.kind === 'tool' && item.compaction);
    expect(running).toHaveLength(1);
    expect(running[0]).toMatchObject({ status: 'running' });

    harness.emitTimeline(AGENT_ID, {
      agentId: AGENT_ID,
      timestamp: '2025-01-02T00:00:02.000Z',
      epoch: 'epoch-1',
      seq: 2,
      event: {
        type: 'timeline',
        provider: 'provider-1',
        item: { type: 'compaction', status: 'completed', trigger: 'auto', preTokens: 120_000 },
      },
    });
    const done = useApp.getState().conversations[AGENT_ID]!.items.filter((item) => item.kind === 'tool' && item.compaction);
    // Replace the active marker in place to avoid leaving a permanent compaction spinner.
    expect(done).toHaveLength(1);
    expect(done[0]).toMatchObject({ status: 'done', compactionTrigger: 'auto', compactionPreTokens: 120_000 });
    await harness.runtime.stop();
  });

  it('handles turn lifecycle, live reasoning completion, real duration, and idle restoration', async () => {
    const harness = createHarness();
    await harness.runtime.start();
    await openConversation(harness);
    const conversation = useApp.getState().conversations[AGENT_ID]!;
    const startedAt = '2025-01-02T00:00:00.000Z';
    harness.emitTimeline(AGENT_ID, {
      agentId: AGENT_ID,
      timestamp: startedAt,
      event: { type: 'turn_started', provider: 'provider-1', turnId: 'turn-1' },
    });
    harness.emitTimeline(AGENT_ID, {
      agentId: AGENT_ID,
      timestamp: '2025-01-02T00:00:00.250Z',
      epoch: 'epoch-1',
      seq: 1,
      event: { type: 'timeline', provider: 'provider-1', item: { type: 'reasoning', text: 'thinking' }, turnId: 'turn-1' },
    });
    expect(useApp.getState().conversations[AGENT_ID]?.items.at(-1)).toMatchObject({ kind: 'thinking', done: false });
    harness.emitTimeline(AGENT_ID, {
      agentId: AGENT_ID,
      timestamp: '2025-01-02T00:00:02.000Z',
      event: { type: 'turn_completed', provider: 'provider-1', turnId: 'turn-1' },
    });

    const after = useApp.getState().conversations[AGENT_ID]!;
    expect(after.status).toBe('idle');
    expect(after.items.find((item) => item.kind === 'thinking')).toMatchObject({ done: true, durationMs: 1750 });
    expect(after.items.at(-1)).toMatchObject({ kind: 'turn_end', status: 'completed', durationMs: 2000 });
    expect(conversation.items).toHaveLength(0);
    await harness.runtime.stop();
  });

  it('keeps permission timestamps stable and clears stale pending snapshots after resolution', async () => {
    const firstRequest = { id: 'permission-1', provider: 'provider-1', name: 'write', kind: 'tool' } as never;
    const secondRequest = { id: 'permission-2', provider: 'provider-1', name: 'shell', kind: 'tool' } as never;
    const harness = createHarness();
    await harness.runtime.start();
    await openConversation(harness);
    const pendingAgent = agent(AGENT_ID, {
      status: 'running',
      pendingPermissions: [firstRequest, secondRequest],
      updatedAt: '2025-01-01T12:34:56.000Z',
    });
    harness.emitAgentUpdate(pendingAgent);
    const permissionItem = useApp.getState().conversations[AGENT_ID]?.items.find((item) => item.id === 'permission:permission-1');
    expect(permissionItem).toMatchObject({ kind: 'permission', createdAt: Date.parse('2025-01-01T12:34:56.000Z') });

    harness.emitTimeline(AGENT_ID, {
      agentId: AGENT_ID,
      timestamp: '2025-01-02T00:00:01.000Z',
      event: { type: 'permission_resolved', provider: 'provider-1', requestId: 'permission-1', resolution: { behavior: 'deny', interrupt: false } },
    });
    expect(useApp.getState().conversations[AGENT_ID]?.status).toBe('permission');
    expect(useApp.getState().conversations[AGENT_ID]?.items.find((item) => item.id === 'permission:permission-1')).toMatchObject({ status: 'denied', createdAt: Date.parse('2025-01-01T12:34:56.000Z') });

    await harness.runtime.respondToPermission(AGENT_ID, 'permission-2', { behavior: 'allow' });
    expect(harness.permissionResponse).toHaveBeenCalledWith({ requestId: 'permission-2', response: { behavior: 'allow' } });
    expect(useApp.getState().conversations[AGENT_ID]?.status).toBe('running');
    await harness.runtime.stop();
  });

  it('merges live cursors without moving minSeq forward and handles failed/canceled turn statuses', async () => {
    const harness = createHarness();
    await harness.runtime.start();
    await openConversation(harness);
    harness.emitTimeline(AGENT_ID, {
      agentId: AGENT_ID,
      timestamp: '2025-01-02T00:00:00.000Z',
      epoch: 'epoch-1',
      seq: 1,
      event: { type: 'timeline', provider: 'provider-1', item: { type: 'assistant_message', messageId: 'm-1', text: 'one' } },
    });
    harness.emitTimeline(AGENT_ID, {
      agentId: AGENT_ID,
      timestamp: '2025-01-02T00:00:01.000Z',
      epoch: 'epoch-1',
      seq: 2,
      event: { type: 'timeline', provider: 'provider-1', item: { type: 'assistant_message', messageId: 'm-2', text: 'two' } },
    });
    const status = agent(AGENT_ID, { status: 'running' });
    harness.emitAgentUpdate(status);
    harness.emitTimeline(AGENT_ID, {
      agentId: AGENT_ID,
      timestamp: '2025-01-02T00:00:02.000Z',
      event: { type: 'turn_failed', provider: 'provider-1', turnId: 'turn-fail', error: 'failed' },
    });
    const conversation = useApp.getState().conversations[AGENT_ID]!;
    expect(conversation.status).toBe('idle');
    expect(conversation.items.at(-1)).toMatchObject({ kind: 'assistant', text: 'failed' });
    expect(conversation.items.find((item) => item.kind === 'turn_end')).toMatchObject({ status: 'failed' });
    expect(conversation.items.slice(0, 2).map((item) => item.seqRange?.start)).toEqual([1, 2]);
    harness.emitTimeline(AGENT_ID, {
      agentId: AGENT_ID,
      timestamp: '2025-01-02T00:00:03.000Z',
      event: { type: 'turn_started', provider: 'provider-1', turnId: 'turn-cancel' },
    });
    harness.emitTimeline(AGENT_ID, {
      agentId: AGENT_ID,
      timestamp: '2025-01-02T00:00:04.000Z',
      event: { type: 'turn_canceled', provider: 'provider-1', turnId: 'turn-cancel', reason: 'user' },
    });
    expect(useApp.getState().conversations[AGENT_ID]?.status).toBe('idle');
    expect(useApp.getState().conversations[AGENT_ID]?.items.at(-1)).toMatchObject({ kind: 'turn_end', status: 'canceled', durationMs: 1000 });
    await harness.runtime.stop();
  });

  it('keeps a single turn end row when cancel races the canceled stream event', async () => {
    const harness = createHarness();
    await harness.runtime.start();
    await openConversation(harness);
    harness.emitTimeline(AGENT_ID, {
      agentId: AGENT_ID,
      timestamp: '2025-01-02T00:00:00.000Z',
      event: { type: 'turn_started', provider: 'provider-1', turnId: 'turn-1' },
    });

    await harness.runtime.cancel(AGENT_ID);
    const ended = useApp.getState().conversations[AGENT_ID]!.items.filter((item) => item.kind === 'turn_end');
    expect(ended).toHaveLength(1);
    expect(ended[0]).toMatchObject({ status: 'canceled' });

    harness.emitTimeline(AGENT_ID, {
      agentId: AGENT_ID,
      timestamp: '2025-01-02T00:00:02.000Z',
      event: { type: 'turn_canceled', provider: 'provider-1', turnId: 'turn-1', reason: 'user' },
    });
    expect(useApp.getState().conversations[AGENT_ID]!.items.filter((item) => item.kind === 'turn_end')).toHaveLength(1);
    expect(useApp.getState().conversations[AGENT_ID]?.status).toBe('idle');
    await harness.runtime.stop();
  });

  it('serially resyncs after a connection generation transition during directory loading', async () => {
    let release!: () => void;
    const blocked = new Promise<void>((resolve) => { release = resolve; });
    const harness = createHarness({ blockAgentList: blocked });
    const started = harness.runtime.start();
    await vi.waitFor(() => expect(harness.api.agents.list).toHaveBeenCalledTimes(1));

    harness.setPoolSnapshot({ status: 'ready', hosts: [{ ...hostSnapshot, phase: 'offline', generation: 2 }] });
    release();
    await started;

    expect(useApp.getState().hosts.find((entry) => entry.id === SERVER_ID)?.online).toBe(false);
    await harness.runtime.stop();
  });

  it('preserves an optimistic local conversation across a directory resync', async () => {
    const harness = createHarness();
    await harness.runtime.start();
    const draftId = useApp.getState().createConversation('Not synced yet');
    harness.setPoolSnapshot({ status: 'ready', hosts: [{ ...hostSnapshot, generation: 2 }] });
    await vi.waitFor(() => expect(harness.api.agents.list).toHaveBeenCalledTimes(2));
    expect(useApp.getState().conversations[draftId]).toMatchObject({ title: 'Not synced yet', items: [] });
    await harness.runtime.stop();
  });

  it('renames the host when a later snapshot carries a refreshed automatic name', async () => {
    const harness = createHarness();
    await harness.runtime.start();
    expect(useApp.getState().hosts.find((entry) => entry.id === SERVER_ID)?.name).toBe('Desk');

    harness.setPoolSnapshot({ status: 'ready', hosts: [{ ...hostSnapshot, displayName: 'Desk renamed' }] });

    await vi.waitFor(() => expect(useApp.getState().hosts.find((entry) => entry.id === SERVER_ID)?.name).toBe('Desk renamed'));
    // Renaming alone should not resync the directory.
    expect(harness.api.agents.list).toHaveBeenCalledTimes(1);
    await harness.runtime.stop();
  });

  it('creates with daemon-assigned identity, omits empty config values, and preserves optimistic message identity', async () => {
    const harness = createHarness();
    await harness.runtime.start();
    const state = useApp.getState();
    state.setDraftConfig({ provider: 'provider-1', modelId: 'model-1', thinkingId: '', modeId: '' });
    const draftId = state.createConversation('First prompt');
    const draft = useApp.getState().conversations[draftId]!;
    useApp.getState().upsertConversation({ ...draft, config: { provider: 'provider-1', modelId: 'model-1', thinkingId: '', modeId: '' } });

    await harness.runtime.send(draftId, 'hello');

    // Bind the new agent to the selected workspace so the daemon never creates a duplicate from cwd.
    expect(harness.workspaceCreateCalls[0]).toMatchObject({
      workspaceId: 'workspace-1',
      options: { idempotencyKey: draft.creationKey },
    });
    expect(harness.workspaceCreateCalls[0]?.options).not.toHaveProperty('agentId');
    expect(harness.workspaceCreateCalls[0]?.options).not.toHaveProperty('cwd');
    expect(harness.workspaceCreateCalls[0]?.options.config).toEqual({ provider: 'provider-1/model-1' });
    const created = useApp.getState().conversations[CREATED_ID];
    expect(created).toBeDefined();
    expect(useApp.getState().conversations[draftId]).toBeUndefined();
    expect(created?.items.find((item) => item.kind === 'user')).toMatchObject({
      id: '33333333-3333-4333-8333-333333333333',
      clientMessageId: '33333333-3333-4333-8333-333333333333',
      sendStatus: 'sent',
    });
    expect(created?.localDraftId).toBe(draftId);
    harness.emitAgentUpdate(agent(CREATED_ID, { title: 'Created with stable composer identity' }));
    expect(useApp.getState().conversations[CREATED_ID]?.localDraftId).toBe(draftId);
    expect(harness.sends[0]?.agentId).toBe(CREATED_ID);
    await harness.runtime.stop();
  });

  it('cancels attachment reading before SDK upload and does not send to the agent', async () => {
    let readingStarted!: () => void;
    const reading = new Promise<void>((resolve) => { readingStarted = resolve; });
    const harness = createHarness({
      uploadAttachment: async (_client, _attachment, uploadOptions) => new Promise((_, reject) => {
        uploadOptions?.onUpdate?.({ uploadStatus: 'reading', progress: 0.25 });
        readingStarted();
        uploadOptions?.signal?.addEventListener('abort', () => reject(uploadOptions.signal?.reason), { once: true });
      }),
    });
    await harness.runtime.start();
    const attachment = { id: 'file-1', kind: 'file' as const, name: 'a.txt', uri: 'file:///a.txt', mimeType: 'text/plain', size: 10 };
    const sending = harness.runtime.send(AGENT_ID, 'with file', [attachment]);
    await reading;
    await harness.runtime.cancel(AGENT_ID);
    await expect(sending).rejects.toThrow('attachment_upload_canceled');
    expect(harness.sends).toHaveLength(0);
    expect(useApp.getState().conversations[AGENT_ID]?.items.at(-1)).toMatchObject({ kind: 'user', sendStatus: 'failed' });
    await harness.runtime.stop();
  });

  it('does not pretend Paseo SDK upload can be cancelled once network transfer has begun', async () => {
    let finishUpload!: (value: { type: 'uploaded_file'; id: string; fileName: string; mimeType: string; size: number; path: string }) => void;
    let uploadingStarted!: () => void;
    const started = new Promise<void>((resolve) => { uploadingStarted = resolve; });
    const harness = createHarness({
      uploadAttachment: async (_client, _attachment, uploadOptions) => new Promise((resolve) => {
        uploadOptions?.onUpdate?.({ uploadStatus: 'uploading' });
        uploadingStarted();
        finishUpload = resolve;
      }),
    });
    await harness.runtime.start();
    const attachment = { id: 'file-2', kind: 'file' as const, name: 'b.txt', uri: 'file:///b.txt', mimeType: 'text/plain', size: 10 };
    const sending = harness.runtime.send(AGENT_ID, 'with file', [attachment]);
    await started;
    await expect(harness.runtime.cancel(AGENT_ID)).rejects.toThrow('paseo_upload_not_cancellable');
    finishUpload({ type: 'uploaded_file', id: 'remote-1', fileName: 'b.txt', mimeType: 'text/plain', size: 10, path: '/remote/b.txt' });
    await sending;
    expect(harness.sends).toHaveLength(1);
    await harness.runtime.stop();
  });

  it('retains direct children across snapshots, opens them as chats and hides them from the drawer', async () => {
    const labels = { 'paseo.parent-agent-id': AGENT_ID };
    const child = agent('child', { labels, status: 'running' });
    const harness = createHarness({ agents: [agent(), child, agent('grandchild', { labels: { 'paseo.parent-agent-id': child.id } })] });
    await harness.runtime.start();
    const children = () => childConversations(useApp.getState().conversations, AGENT_ID);
    const drawer = () => drawerConversations(useApp.getState().conversations, SERVER_ID, workspace.id).map((cv) => cv.id);
    expect(drawer()).toEqual([AGENT_ID]);
    expect(children().map((cv) => cv.id)).toEqual([child.id]);
    expect(canArchiveChild(children()[0]!)).toBe(false);
    expect(subagentCounts(children(), [])).toEqual({ total: 1, running: 1 });
    await openConversation(harness, child.id);
    expect(harness.daemonClient.listProviderSubagents).toHaveBeenCalledWith(child.id);
    await openConversation(harness);
    harness.emitAgentUpdate(agent('child', { labels, status: 'closed' }));
    expect(canArchiveChild(children()[0]!)).toBe(true);
    expect(drawer()).toEqual([AGENT_ID]);
    const removed = harness.runtime.beginArchiveConversation(child.id)!;
    harness.emitAgentUpdate(agent('child', { labels }));
    expect(subagentCounts(children(), [])).toBeNull();
    harness.runtime.restoreArchivedConversation(removed);
    expect(children()).toEqual([removed]);
    await harness.runtime.commitArchiveConversation(harness.runtime.beginArchiveConversation(child.id)!);
    expect(harness.archiveAgent).toHaveBeenCalledOnce();
    expect(children()).toEqual([]);
    await harness.runtime.stop();
  });

  it('tracks label changes without making a running or initializing child archivable', async () => {
    const harness = createHarness();
    await harness.runtime.start();
    const labels = { 'paseo.parent-agent-id': AGENT_ID };
    const children = () => childConversations(useApp.getState().conversations, AGENT_ID);
    for (const status of ['initializing', 'running', 'idle', 'error', 'closed'] as const) {
      harness.emitAgentUpdate(agent('new', { labels, status }));
      expect(canArchiveChild(children()[0]!)).toBe(['idle', 'error', 'closed'].includes(status));
    }
    harness.emitAgentUpdate(agent('new', { labels, backgroundWork: { count: 1 } }));
    expect(canArchiveChild(children()[0]!)).toBe(false);
    harness.emitAgentUpdate(agent('new', { labels: {} }));
    expect(children()).toEqual([]);
    expect(drawerConversations(useApp.getState().conversations, SERVER_ID, workspace.id).map((cv) => cv.id))
      .toContain('new');
    await harness.runtime.stop();
  });

  it('keeps locally hidden conversations out of directory resync until undo or archive commit', async () => {
    const harness = createHarness();
    await harness.runtime.start();
    const conversation = useApp.getState().conversations[AGENT_ID]!;
    expect(harness.runtime.beginArchiveConversation(AGENT_ID)).toEqual(conversation);
    expect(useApp.getState().conversations[AGENT_ID]).toBeUndefined();

    harness.setPoolSnapshot({ status: 'ready', hosts: [{ ...hostSnapshot, generation: 2 }] });
    await vi.waitFor(() => expect(harness.api.agents.list).toHaveBeenCalledTimes(2));
    expect(useApp.getState().conversations[AGENT_ID]).toBeUndefined();

    harness.runtime.restoreArchivedConversation(conversation);
    expect(useApp.getState().conversations[AGENT_ID]).toEqual(conversation);
    await harness.runtime.stop();
  });

  it('restores a locally hidden conversation when the daemon rejects archive', async () => {
    const harness = createHarness();
    await harness.runtime.start();
    const conversation = useApp.getState().conversations[AGENT_ID]!;
    harness.runtime.beginArchiveConversation(AGENT_ID);
    harness.archiveAgent.mockRejectedValueOnce(new Error('archive_failed'));

    await expect(harness.runtime.commitArchiveConversation(conversation)).rejects.toThrow('archive_failed');
    expect(useApp.getState().conversations[AGENT_ID]).toEqual(conversation);
    await harness.runtime.stop();
  });

  it('does not resurrect an agent already archived remotely when local cache deletion fails', async () => {
    const harness = createHarness();
    await harness.runtime.start();
    const conversation = useApp.getState().conversations[AGENT_ID]!;
    harness.runtime.beginArchiveConversation(AGENT_ID);
    vi.mocked(harness.cache.removeConversation).mockRejectedValueOnce(new Error('sqlite_busy'));

    await expect(harness.runtime.commitArchiveConversation(conversation)).rejects.toThrow('sqlite_busy');
    expect(harness.archiveAgent).toHaveBeenCalledOnce();
    expect(useApp.getState().conversations[AGENT_ID]).toBeUndefined();
    await harness.runtime.stop();
  });

  it('does not replay removed-host preferences after a later runtime restart', async () => {
    const harness = createHarness();
    await harness.runtime.start();
    await harness.runtime.persistWorkspace(SERVER_ID, 'workspace-1');
    await harness.runtime.persistConfig(SERVER_ID, { provider: 'provider-1', modelId: 'model-1', thinkingId: '', modeId: '' });
    vi.mocked(harness.cache.putPreference).mockClear();

    harness.setPoolSnapshot({ status: 'ready', hosts: [] });
    await vi.waitFor(() => expect(harness.cache.removeHost).toHaveBeenCalledWith(SERVER_ID));
    await harness.runtime.stop();
    await harness.runtime.start();

    expect(harness.cache.putPreference).not.toHaveBeenCalled();
    await harness.runtime.stop();
  });

  it('does not lose preferences changed while SQLite is still hydrating and keeps runtime start idempotent', async () => {
    const harness = createHarness({ preferences: { 'settings:theme': 'dark', 'settings:haptics': false } });
    const starting = harness.runtime.start();
    await harness.runtime.persistSettings({ theme: 'light', haptics: true, quotaDisplay: 'remaining' });
    await starting;
    await harness.runtime.start();

    expect(useApp.getState().settings).toEqual({ theme: 'light', haptics: true, language: 'system', sendBehavior: 'queue', quotaDisplay: 'remaining' });
    expect(harness.cache.putPreference).toHaveBeenCalledWith('settings:theme', 'light');
    expect(harness.cache.putPreference).toHaveBeenCalledWith('settings:haptics', true);
    expect(harness.cache.putPreference).toHaveBeenCalledWith('settings:quotaDisplay', 'remaining');
    expect(harness.cache.hydrate).toHaveBeenCalledOnce();
    await harness.runtime.stop();
  });

  it('persists renamed host snapshots while the host is offline', async () => {
    const harness = createHarness();
    await harness.runtime.start();
    harness.setPoolSnapshot({
      status: 'ready',
      hosts: [{ ...hostSnapshot, displayName: 'Renamed offline', phase: 'offline', generation: 2 }],
    });
    await vi.waitFor(() => expect(useApp.getState().hosts[0]).toMatchObject({ name: 'Renamed offline', online: false }));
    expect(harness.cache.putHost).toHaveBeenCalledWith(expect.objectContaining({ id: SERVER_ID, name: 'Renamed offline', online: false }));
    await harness.runtime.stop();
  });

  it('persists host preferences and performs real rename/archive operations', async () => {
    const harness = createHarness({ preferences: { 'settings:theme': 'dark', 'settings:haptics': false, 'settings:sendBehavior': 'steer', 'settings:quotaDisplay': 'remaining' } });
    await harness.runtime.start();
    expect(useApp.getState().settings).toEqual({ theme: 'dark', haptics: false, language: 'system', sendBehavior: 'steer', quotaDisplay: 'remaining' });

    await harness.runtime.persistWorkspace(SERVER_ID, 'workspace-1');
    await harness.runtime.persistConfig(SERVER_ID, { provider: 'provider-1', modelId: 'model-1', thinkingId: '', modeId: '' });
    await harness.runtime.persistSettings({ theme: 'light', haptics: true });
    await harness.runtime.renameConversation(AGENT_ID, 'Renamed');
    expect(harness.daemonClient.updateAgent).toHaveBeenCalledWith(AGENT_ID, { name: 'Renamed' });
    expect(useApp.getState().conversations[AGENT_ID]?.title).toBe('Renamed');

    const removed = useApp.getState().removeConversation(AGENT_ID)!;
    await harness.runtime.archiveConversation(AGENT_ID, removed);
    expect(harness.archiveAgent).toHaveBeenCalledOnce();
    expect(useApp.getState().conversations[AGENT_ID]).toBeUndefined();
    expect(harness.cache.removeConversation).toHaveBeenCalledWith(AGENT_ID);
    expect(harness.cache.putPreference).toHaveBeenCalledWith('workspace:host-1', 'workspace-1');
    expect(harness.cache.putPreference).toHaveBeenCalledWith('settings:theme', 'light');
    await harness.runtime.stop();
  });

  it('keeps failed creation as a local draft and reuses its stable clientMessageId on retry', async () => {
    const failed = createHarness({ createFails: true });
    await failed.runtime.start();
    useApp.getState().setDraftConfig({ provider: 'provider-1', modelId: 'model-1' });
    const draftId = useApp.getState().createConversation('Retry me');
    await expect(failed.runtime.send(draftId, 'retry me')).rejects.toThrow('create_failed');
    const failedItem = useApp.getState().conversations[draftId]?.items.find((item) => item.kind === 'user');
    expect(failedItem).toMatchObject({ sendStatus: 'failed', text: 'retry me' });
    failed.setCreateFails(false);
    await failed.runtime.retrySend(draftId, failedItem!.id);
    const migrated = useApp.getState().conversations[CREATED_ID];
    expect(migrated?.items.find((item) => item.kind === 'user')).toMatchObject({
      id: failedItem!.id,
      sendStatus: 'sent',
    });
    expect(failed.sends[0]?.options.messageId).toBe(failedItem!.id);
    await failed.runtime.stop();
  });

  it('shows the whole directory before providers resolve and loads no timeline on the first sync', async () => {
    const workspaces = [workspace, { ...workspace, id: 'workspace-2', name: 'Second', workspaceDirectory: 'D:\\second' }];
    const agents = Array.from({ length: 50 }, (_, index) => agent(`agent-${index}`, {
      workspaceId: index % 2 === 0 ? 'workspace-1' : 'workspace-2',
      title: `Agent ${index}`,
    }));
    const providers = deferred<unknown>();
    const harness = createHarness({ agents, workspaces, providerSnapshot: () => providers.promise });
    await harness.runtime.start();

    expect(harness.api.agents.list).toHaveBeenCalledOnce();
    expect(harness.timelineRefetchCalls).toHaveLength(0);
    expect(Object.keys(useApp.getState().conversations)).toHaveLength(50);
    expect(useApp.getState().workspaces).toHaveLength(2);
    expect(harness.cache.putDirectorySnapshot).toHaveBeenCalledOnce();
    expect(useApp.getState().conversations['agent-0']?.config.thinkingId).toBe('');

    providers.resolve(providerSnapshot);
    await vi.waitFor(() => expect(useApp.getState().conversations['agent-0']?.config.thinkingId).toBe('think-1'));
    expect(useApp.getState().providersByHost[SERVER_ID]).toHaveLength(1);
    expect(harness.timelineRefetchCalls).toHaveLength(0);
    await harness.runtime.stop();
  });

  it('loads and subscribes only the opened conversation timeline, evicting the oldest beyond three', async () => {
    const ids = ['agent-a', 'agent-b', 'agent-c', 'agent-d'];
    const harness = createHarness({ agents: ids.map((id) => agent(id, { title: id })) });
    await harness.runtime.start();
    expect(harness.timelineRefetchCalls).toHaveLength(0);

    await openConversation(harness, 'agent-a');
    expect(harness.timelineRefetchCalls.map((call) => call.agentId)).toEqual(['agent-a']);
    expect(harness.timelineRefetchCalls[0]?.options).toMatchObject({ direction: 'tail', limit: 80 });
    expect(harness.timelineRefetchCalls[0]?.options).not.toHaveProperty('wholeTurns');

    await openConversation(harness, 'agent-b');
    expect(harness.timelineRefetchCalls.map((call) => call.agentId)).toEqual(['agent-a', 'agent-b']);
    await openConversation(harness, 'agent-c');
    await openConversation(harness, 'agent-d');

    await vi.waitFor(() => expect(harness.timelineReleaseCounts.get('agent-a')).toBe(1));
    expect(harness.timelineListeners.get('agent-a')?.size ?? 0).toBe(0);
    expect(harness.timelineReleaseCounts.get('agent-b')).toBeUndefined();
    expect(harness.timelineListeners.get('agent-d')?.size).toBe(1);
    expect(harness.timelineRefetchCalls).toHaveLength(4);
    await harness.runtime.stop();
  });

  it('catches up with the cached cursor instead of fetching a tail page', async () => {
    const cachedConversation: Conversation = {
      id: AGENT_ID,
      hostId: SERVER_ID,
      workspaceId: 'workspace-1',
      title: 'Cached conversation',
      config: { provider: 'provider-1', modelId: 'model-1', thinkingId: '', modeId: '' },
      updatedAt: 0,
      status: 'idle',
      items: [],
    };
    const harness = createHarness();
    vi.mocked(harness.cache.hydrate).mockResolvedValue({
      hosts: [],
      workspaces: [],
      providersByHost: {},
      conversations: [cachedConversation],
      cursors: { [AGENT_ID]: { epoch: 'epoch-1', minSeq: 10, maxSeq: 30, hasOlder: true, hasNewer: false } },
      preferences: {},
    });
    vi.mocked(harness.cache.readTimeline).mockResolvedValue([
      { kind: 'assistant', id: 'epoch-1:10', createdAt: 10, text: 'cached', seqRange: { epoch: 'epoch-1', start: 10, end: 30 } },
    ]);
    await harness.runtime.start();
    await openConversation(harness, AGENT_ID);

    expect(harness.timelineRefetchCalls).toHaveLength(1);
    expect(harness.timelineRefetchCalls[0]).toMatchObject({
      agentId: AGENT_ID,
      options: { direction: 'after', cursor: { epoch: 'epoch-1', seq: 30 } },
    });
    await harness.runtime.stop();
  });

  it('merges directory deltas that arrive during the first list without a second sync or timeline fetch', async () => {
    const listing = deferred<void>();
    const harness = createHarness({ blockAgentList: listing.promise });
    const started = harness.runtime.start();
    await vi.waitFor(() => expect(harness.api.agents.list).toHaveBeenCalledOnce());

    harness.emitAgentUpdate(agent(AGENT_ID, { title: 'Renamed during list', model: 'model-2', status: 'running' }));
    harness.emitAgentUpdate(agent('agent-late', { title: 'Appeared during list' }));
    harness.emitWorkspaceUpdate({ kind: 'upsert', workspace: { ...workspace, name: 'Workspace renamed' } });
    harness.emitProviderSnapshot(providerSnapshot);

    listing.resolve();
    await started;
    await settle();

    expect(useApp.getState().conversations[AGENT_ID]).toMatchObject({ title: 'Renamed during list', status: 'running' });
    expect(useApp.getState().conversations[AGENT_ID]?.config.modelId).toBe('model-2');
    expect(useApp.getState().conversations['agent-late']).toMatchObject({ title: 'Appeared during list' });
    expect(useApp.getState().workspaces.find((entry) => entry.id === 'workspace-1')?.name).toBe('Workspace renamed');
    expect(useApp.getState().providersByHost[SERVER_ID]).toHaveLength(1);
    expect(harness.api.agents.list).toHaveBeenCalledOnce();
    expect(harness.timelineRefetchCalls).toHaveLength(0);
    await harness.runtime.stop();
  });

  it('adds a conversation for an agent that appears in the directory without loading its timeline', async () => {
    const harness = createHarness();
    await harness.runtime.start();

    harness.emitAgentUpdate(agent('agent-new', { title: 'Fresh agent' }));
    expect(useApp.getState().conversations['agent-new']).toMatchObject({ title: 'Fresh agent', items: [], status: 'idle' });
    await vi.waitFor(() => expect(harness.cache.putConversation).toHaveBeenCalledWith(expect.objectContaining({ id: 'agent-new' })));
    expect(harness.timelineRefetchCalls).toHaveLength(0);
    expect(harness.timelineListeners.get('agent-new')?.size ?? 0).toBe(0);
    await harness.runtime.stop();
  });

  it('derives sidebar status and pending permissions from directory snapshots alone', async () => {
    const harness = createHarness();
    await harness.runtime.start();

    harness.emitAgentUpdate(agent(AGENT_ID, { status: 'running' }));
    expect(useApp.getState().conversations[AGENT_ID]?.status).toBe('running');

    const request = { id: 'permission-9', provider: 'provider-1', name: 'shell', kind: 'tool' } as never;
    harness.emitAgentUpdate(agent(AGENT_ID, { status: 'running', pendingPermissions: [request] }));
    expect(useApp.getState().conversations[AGENT_ID]?.status).toBe('permission');
    expect(useApp.getState().conversations[AGENT_ID]?.items.find((item) => item.id === 'permission:permission-9'))
      .toMatchObject({ kind: 'permission', status: 'pending' });

    harness.emitAgentUpdate(agent(AGENT_ID, { status: 'idle' }));
    expect(useApp.getState().conversations[AGENT_ID]?.status).toBe('idle');
    expect(harness.timelineListeners.get(AGENT_ID)?.size ?? 0).toBe(0);
    expect(harness.timelineRefetchCalls).toHaveLength(0);
    await harness.runtime.stop();
  });

  it('subscribes and streams when sending into a conversation that was never opened', async () => {
    const harness = createHarness();
    await harness.runtime.start();
    expect(harness.timelineListeners.get(AGENT_ID)?.size ?? 0).toBe(0);

    await harness.runtime.send(AGENT_ID, 'hello');
    await vi.waitFor(() => expect(harness.timelineListeners.get(AGENT_ID)?.size).toBe(1));
    harness.emitTimeline(AGENT_ID, {
      agentId: AGENT_ID,
      timestamp: '2025-01-02T00:00:01.000Z',
      epoch: 'epoch-1',
      seq: 1,
      event: { type: 'timeline', provider: 'provider-1', item: { type: 'assistant_message', messageId: 'live-1', text: 'streamed' } },
    });
    await vi.waitFor(() => expect(useApp.getState().conversations[AGENT_ID]?.items.some((item) => item.id === 'live-1')).toBe(true));
    expect(harness.sends).toHaveLength(1);
    await harness.runtime.stop();
  });

  it('queues a running conversation without an optimistic row when the host supports the queue', async () => {
    const harness = createHarness({ agentMessageQueue: true });
    await harness.runtime.start();
    await openConversation(harness);
    useApp.getState().setStatus(AGENT_ID, 'running');

    await harness.runtime.send(AGENT_ID, 'later');
    expect(useApp.getState().conversations[AGENT_ID]?.items.some((item) => item.kind === 'user')).toBe(false);
    expect(harness.sends.at(-1)?.options.activeTurnBehavior).toBe('queue');

    harness.emitQueue([{ id: 'q1', text: 'later', sender: { kind: 'user' }, state: 'queued' }]);
    expect(useApp.getState().queues[AGENT_ID]).toMatchObject([{ id: 'q1', text: 'later', state: 'queued', editable: true }]);
    await harness.runtime.stop();
  });

  it('keeps the optimistic row when the host has no server-side queue', async () => {
    const harness = createHarness();
    await harness.runtime.start();
    await openConversation(harness);
    useApp.getState().setStatus(AGENT_ID, 'running');

    await harness.runtime.send(AGENT_ID, 'later');
    expect(useApp.getState().conversations[AGENT_ID]?.items.some((item) => item.kind === 'user' && item.text === 'later')).toBe(true);
    expect(harness.sends.at(-1)?.options.activeTurnBehavior).toBe('queue');
    await harness.runtime.stop();
  });

  it('steers or interrupts a running turn instead of queueing', async () => {
    for (const behavior of ['steer', 'interrupt'] as const) {
      const harness = createHarness({ agentMessageQueue: true });
      await harness.runtime.start();
      await openConversation(harness);
      useApp.getState().setStatus(AGENT_ID, 'running');
      useApp.getState().setSettings({ sendBehavior: behavior });

      await harness.runtime.send(AGENT_ID, behavior);
      expect(useApp.getState().conversations[AGENT_ID]?.items.some((item) => item.kind === 'user' && item.text === behavior)).toBe(true);
      expect(harness.sends.at(-1)?.options.activeTurnBehavior).toBe(behavior);
      await harness.runtime.stop();
    }
  });

  it('does not mistake the new turn for a finished one when an interrupted turn ends', async () => {
    const harness = createHarness({ agentMessageQueue: true });
    await harness.runtime.start();
    await openConversation(harness);
    harness.emitTimeline(AGENT_ID, {
      agentId: AGENT_ID,
      timestamp: '2025-01-02T00:00:00.000Z',
      event: { type: 'turn_started', provider: 'provider-1', turnId: 'turn-1' },
    });
    useApp.getState().setSettings({ sendBehavior: 'interrupt' });
    await harness.runtime.send(AGENT_ID, 'go');

    harness.emitTimeline(AGENT_ID, {
      agentId: AGENT_ID,
      timestamp: '2025-01-02T00:00:01.000Z',
      event: { type: 'turn_canceled', provider: 'provider-1', reason: 'interrupted', turnId: 'turn-1' },
    });

    const items = useApp.getState().conversations[AGENT_ID]!.items;
    // Insert the end marker before the newly sent message.
    expect(items.map((item) => item.kind)).toEqual(['turn_end', 'user']);
    expect(items.at(-1)).toMatchObject({ kind: 'user', text: 'go' });
    const rows = buildRows(items, 'idle');
    expect(rows.at(-1)).toMatchObject({ type: 'user' });
    expect(rows.some((row) => row.type === 'end')).toBe(true);
    await harness.runtime.stop();
  });

  it('records usage from turn_completed and standalone usage events', async () => {
    const harness = createHarness();
    await harness.runtime.start();
    await openConversation(harness);

    harness.emitTimeline(AGENT_ID, {
      agentId: AGENT_ID,
      timestamp: '2025-01-02T00:00:01.000Z',
      event: {
        type: 'turn_completed',
        provider: 'provider-1',
        turnId: 'turn-1',
        usage: { contextWindowUsedTokens: 60_000, contextWindowMaxTokens: 200_000, outputTokens: 900 },
      },
    });
    expect(useApp.getState().conversations[AGENT_ID]?.usage).toEqual({
      contextWindowUsedTokens: 60_000,
      contextWindowMaxTokens: 200_000,
      outputTokens: 900,
    });

    harness.emitTimeline(AGENT_ID, {
      agentId: AGENT_ID,
      timestamp: '2025-01-02T00:00:02.000Z',
      event: { type: 'usage_updated', provider: 'provider-1', usage: { inputTokens: 12, totalCostUsd: 0.02 } },
    });
    expect(useApp.getState().conversations[AGENT_ID]?.usage).toEqual({ inputTokens: 12, totalCostUsd: 0.02 });
    await harness.runtime.stop();
  });

  it('marks turn_failed errors and retries the turn user message as-is', async () => {
    const uploaded = { id: 'f1', fileName: 'a.png', mimeType: 'image/png', size: 4, path: 'remote/a.png' };
    const upload = vi.fn(async () => ({ ...uploaded, type: 'uploaded_file' as const, role: 'image' as const }));
    const harness = createHarness({ uploadAttachment: upload });
    await harness.runtime.start();
    await openConversation(harness);

    harness.emitTimeline(AGENT_ID, {
      agentId: AGENT_ID,
      timestamp: '2025-01-02T00:00:01.000Z',
      event: { type: 'turn_failed', provider: 'provider-1', error: 'boom', turnId: 'turn-1' },
    });
    const failure = useApp.getState().conversations[AGENT_ID]!.items.find((item) => item.kind === 'assistant');
    expect(failure).toMatchObject({ kind: 'assistant', text: 'boom', error: true });
    const rows = buildRows(useApp.getState().conversations[AGENT_ID]!.items, 'idle');
    expect(rows.some((row) => row.type === 'error')).toBe(true);

    // Retry resends the turn's user message including uploaded attachments.
    const attachment = { id: 'a1', kind: 'image' as const, name: 'a.png', mimeType: 'image/png', size: 4, uri: 'file:///tmp/a.png' };
    await harness.runtime.send(AGENT_ID, 'again', [attachment]);
    expect(harness.sends.at(-1)).toMatchObject({ text: 'again' });
    expect(upload).toHaveBeenCalledTimes(1);
    expect(upload).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ id: 'a1', name: 'a.png', uri: 'file:///tmp/a.png' }), expect.anything());
    expect(harness.sends.at(-1)?.options.attachments).toMatchObject([{ id: 'f1', role: 'image' }]);
    await harness.runtime.stop();
  });

  it('shows the agent error state and clears it once the agent recovers', async () => {
    const harness = createHarness();
    await harness.runtime.start();
    harness.emitAgentUpdate(agent(AGENT_ID, { status: 'error', lastError: 'crashed', updatedAt: '2025-01-02T00:00:00.000Z' }));
    await vi.waitFor(() => expect(useApp.getState().conversations[AGENT_ID]?.agentError).toEqual({ message: 'crashed' }));

    harness.emitAgentUpdate(agent(AGENT_ID, { status: 'idle', updatedAt: '2025-01-02T00:00:05.000Z' }));
    await vi.waitFor(() => expect(useApp.getState().conversations[AGENT_ID]?.agentError).toBeUndefined());
    await harness.runtime.stop();
  });

  it('reports the focused conversation in the heartbeat stream', async () => {
    const harness = createHarness();
    await harness.runtime.start();
    harness.focusedAgentCalls.length = 0;

    await openConversation(harness);
    expect(harness.focusedAgentCalls.at(-1)).toEqual({ hostId: SERVER_ID, agentId: AGENT_ID });

    useApp.getState().open(null);
    expect(harness.focusedAgentCalls.at(-1)).toEqual({ hostId: null, agentId: null });

    useApp.getState().open(AGENT_ID);
    harness.runtime.setAppFocused(false);
    expect(harness.focusedAgentCalls.at(-1)).toEqual({ hostId: null, agentId: null });

    harness.runtime.setAppFocused(true);
    expect(harness.focusedAgentCalls.at(-1)).toEqual({ hostId: SERVER_ID, agentId: AGENT_ID });
    await harness.runtime.stop();
  });

  it('reports no focused agent for a local draft that has no daemon id yet', async () => {
    const harness = createHarness();
    await harness.runtime.start();
    harness.focusedAgentCalls.length = 0;

    const draftId = useApp.getState().createConversation('draft');
    expect(useApp.getState().activeId).toBe(draftId);
    expect(harness.focusedAgentCalls.at(-1)).toEqual({ hostId: null, agentId: null });
    await harness.runtime.stop();
  });

  it('loads a cached timeline on demand when a conversation is opened', async () => {
    const harness = createHarness();
    const cached: TimelineItem[] = [
      { kind: 'user', id: 'cached-1', createdAt: 1, text: 'older question' },
      { kind: 'assistant', id: 'cached-2', createdAt: 2, text: 'older answer' },
    ];
    vi.mocked(harness.cache.readTimeline).mockResolvedValue(cached);
    await harness.runtime.start();
    expect(harness.cache.readTimeline).not.toHaveBeenCalled();
    expect(useApp.getState().conversations[AGENT_ID]?.items).toEqual([]);

    await openConversation(harness);
    await vi.waitFor(() => expect(useApp.getState().conversations[AGENT_ID]?.items).toHaveLength(2));
    expect(useApp.getState().conversations[AGENT_ID]?.items[0]).toBe(cached[0]);
    expect(harness.cache.touchTimeline).toHaveBeenCalledWith(AGENT_ID);
    await harness.runtime.stop();
  });

  it('corrects a trimmed cursor on reopen and pages older history from the retained seq', async () => {
    const cachedConversation: Conversation = {
      id: AGENT_ID,
      hostId: SERVER_ID,
      workspaceId: 'workspace-1',
      title: 'Cached',
      config: { provider: 'provider-1', modelId: 'model-1', thinkingId: '', modeId: '' },
      updatedAt: 0,
      status: 'idle',
      items: [],
    };
    const harness = createHarness({
      timelinePage: () => ({
        epoch: 'epoch-1',
        entries: [],
        window: { minSeq: 200, maxSeq: 200 },
        hasOlder: false,
        hasNewer: false,
        reset: false,
        staleCursor: false,
        gap: false,
      }),
    });
    vi.mocked(harness.cache.hydrate).mockResolvedValue({
      hosts: [],
      workspaces: [],
      providersByHost: {},
      conversations: [cachedConversation],
      // The old cursor points to an evicted position.
      cursors: { [AGENT_ID]: { epoch: 'epoch-1', minSeq: 1, maxSeq: 200, hasOlder: false, hasNewer: false } },
      preferences: {},
    });
    // SQLite rows now start at sequence 200.
    vi.mocked(harness.cache.readTimeline).mockResolvedValue([
      { kind: 'assistant', id: 'm-200', createdAt: 200, text: 'kept', seqRange: { epoch: 'epoch-1', start: 200, end: 200 } },
    ]);

    await harness.runtime.start();
    await openConversation(harness);
    await vi.waitFor(() => expect(harness.timelineRefetchCalls.length).toBeGreaterThan(0));

    harness.timelineRefetchCalls.length = 0;
    await harness.runtime.loadOlder(AGENT_ID);
    expect(harness.timelineRefetchCalls[0]).toMatchObject({
      agentId: AGENT_ID,
      options: { direction: 'before', cursor: { epoch: 'epoch-1', seq: 200 } },
    });
    await harness.runtime.stop();
  });

  it('drops a cursor that the cache cannot back up and rebuilds from the tail', async () => {
    const cachedConversation: Conversation = {
      id: AGENT_ID,
      hostId: SERVER_ID,
      workspaceId: 'workspace-1',
      title: 'Legacy',
      config: { provider: 'provider-1', modelId: 'model-1', thinkingId: '', modeId: '' },
      updatedAt: 0,
      status: 'idle',
      items: [],
    };
    const harness = createHarness();
    vi.mocked(harness.cache.hydrate).mockResolvedValue({
      hosts: [],
      workspaces: [],
      providersByHost: {},
      conversations: [cachedConversation],
      cursors: { [AGENT_ID]: { epoch: 'epoch-1', minSeq: 5, maxSeq: 90, hasOlder: true, hasNewer: false } },
      preferences: {},
    });
    // Legacy v2 rows lack seqRange, making the cursor unreliable.
    vi.mocked(harness.cache.readTimeline).mockResolvedValue([
      { kind: 'assistant', id: 'legacy-1', createdAt: 1, text: 'legacy' },
    ]);

    await harness.runtime.start();
    await openConversation(harness);
    await vi.waitFor(() => expect(harness.timelineRefetchCalls.length).toBeGreaterThan(0));

    expect(harness.timelineRefetchCalls.every((call) => call.options.direction !== 'after')).toBe(true);
    expect(harness.timelineRefetchCalls.some((call) => call.options.direction === 'tail')).toBe(true);
    expect(harness.cache.deleteCursor).toHaveBeenCalledWith(AGENT_ID);
    await harness.runtime.stop();
  });

  it('prunes cached conversations that the directory no longer lists, keeping local drafts', async () => {
    const harness = createHarness();
    await harness.runtime.start();
    const draftId = useApp.getState().createConversation('local draft');

    harness.setPoolSnapshot({ status: 'ready', hosts: [{ ...hostSnapshot, generation: 2 }] });
    await vi.waitFor(() => expect(harness.api.agents.list).toHaveBeenCalledTimes(2));

    await vi.waitFor(() => expect(vi.mocked(harness.cache.pruneConversations).mock.calls.length).toBeGreaterThan(1));
    const [hostId, keep] = vi.mocked(harness.cache.pruneConversations).mock.calls.at(-1)!;
    expect(hostId).toBe(SERVER_ID);
    expect(keep).toContain(AGENT_ID);
    expect(keep).toContain(draftId);
    await harness.runtime.stop();
  });

  it('pages through after responses while hasNewer stays set, then rebuilds the tail', async () => {
    const cachedConversation: Conversation = {
      id: AGENT_ID,
      hostId: SERVER_ID,
      workspaceId: 'workspace-1',
      title: 'Cached',
      config: { provider: 'provider-1', modelId: 'model-1', thinkingId: '', modeId: '' },
      updatedAt: 0,
      status: 'idle',
      items: [],
    };
    let afterCalls = 0;
    const harness = createHarness({
      timelinePage: (_agentId, refetchOptions) => {
        const entry = (seq: number) => ({
          item: { type: 'assistant_message', text: `row ${seq}`, messageId: `m-${seq}` },
          timestamp: '2025-01-02T00:00:0' + (seq % 10) + '.000Z',
          seqStart: seq,
          seqEnd: seq,
          sourceSeqRanges: [],
        });
        if (refetchOptions.direction === 'after') {
          afterCalls += 1;
          return {
            epoch: 'epoch-1',
            entries: [entry(10 + afterCalls)],
            window: { minSeq: 1, maxSeq: 99 },
            startCursor: { seq: 10 + afterCalls },
            endCursor: { seq: 10 + afterCalls },
            hasOlder: true,
            hasNewer: true,
            reset: false,
            staleCursor: false,
            gap: false,
          };
        }
        return {
          epoch: 'epoch-1',
          entries: [entry(99)],
          window: { minSeq: 99, maxSeq: 99 },
          hasOlder: false,
          hasNewer: false,
          reset: false,
          staleCursor: false,
          gap: false,
        };
      },
    });
    vi.mocked(harness.cache.hydrate).mockResolvedValue({
      hosts: [],
      workspaces: [],
      providersByHost: {},
      conversations: [cachedConversation],
      cursors: { [AGENT_ID]: { epoch: 'epoch-1', minSeq: 1, maxSeq: 10, hasOlder: true, hasNewer: false } },
      preferences: {},
    });
    vi.mocked(harness.cache.readTimeline).mockResolvedValue([
      { kind: 'assistant', id: 'epoch-1:1', createdAt: 1, text: 'cached', seqRange: { epoch: 'epoch-1', start: 1, end: 10 } },
    ]);
    await harness.runtime.start();
    await openConversation(harness);

    await vi.waitFor(() => expect(harness.timelineRefetchCalls.some((call) => call.options.direction === 'tail')).toBe(true));
    const after = harness.timelineRefetchCalls.filter((call) => call.options.direction === 'after');
    const limit = 5;
    expect(after.length).toBe(limit + 1);
    expect(after.map((request) => request.options.cursor)).toEqual(
      Array.from({ length: limit + 1 }, (_, at) => ({ epoch: 'epoch-1', seq: 10 + at })),
    );
    expect(useApp.getState().conversations[AGENT_ID]?.items.map((item) => item.id)).toEqual(['m-99']);
    await harness.runtime.stop();
  });

  it('re-lists the directory on reconnect and only catches up the open conversation', async () => {
    const harness = createHarness();
    vi.mocked(harness.cache.readTimeline).mockResolvedValue([
      { kind: 'assistant', id: 'epoch-1:0', createdAt: 0, text: 'cached', seqRange: { epoch: 'epoch-1', start: 0, end: 0 } },
    ]);
    await harness.runtime.start();
    await openConversation(harness);
    harness.timelineRefetchCalls.length = 0;

    harness.setPoolSnapshot({ status: 'ready', hosts: [{ ...hostSnapshot, phase: 'offline', generation: 2 }] });
    await vi.waitFor(() => expect(useApp.getState().hosts.find((entry) => entry.id === SERVER_ID)?.online).toBe(false));

    harness.setPoolSnapshot({ status: 'ready', hosts: [{ ...hostSnapshot, generation: 3 }] });
    await vi.waitFor(() => expect(harness.api.agents.list).toHaveBeenCalledTimes(2));
    await vi.waitFor(() => expect(harness.timelineRefetchCalls).toHaveLength(1));
    expect(harness.timelineRefetchCalls[0]).toMatchObject({
      agentId: AGENT_ID,
      options: { direction: 'after', cursor: { epoch: 'epoch-1', seq: 0 } },
    });
    await harness.runtime.stop();
  });
});

describe('timeline reconciliation', () => {
  beforeEach(() => resetStore());
  afterEach(() => resetStore());

  const timestamp = '2025-01-02T00:00:00.000Z';
  const entry = (seq: number, text = 'row ' + seq) => ({
    item: { type: 'assistant_message', text, messageId: 'm-' + seq }, timestamp, seqStart: seq, seqEnd: seq,
  });
  const page = (entries: ReturnType<typeof entry>[], extra: Record<string, unknown> = {}) => ({
    epoch: 'epoch-1', entries, hasOlder: false, hasNewer: false, window: { minSeq: 1, maxSeq: entries.at(-1)?.seqEnd ?? 0 }, ...extra,
  });
  const live = (seq: number, text?: string) => ({
    agentId: AGENT_ID, timestamp, epoch: 'epoch-1', seq,
    event: { type: 'timeline', provider: 'provider-1', item: entry(seq, text).item },
  });
  const restored = { agentId: AGENT_ID, subscriptionId: 'sub-1', event: { type: 'subscription_restored' } };
  const items = () => useApp.getState().conversations[AGENT_ID]!.items;

  it('publishes completion of an empty first page to list subscribers', async () => {
    const tail = deferred<Record<string, unknown>>();
    const harness = createHarness({ timelinePage: () => tail.promise });
    await harness.runtime.start();
    await openConversation(harness);
    const loaded = () => harness.runtime.hasLoadedTimeline(AGENT_ID);
    const observed = vi.fn();
    const unsubscribe = useApp.subscribe(() => { if (loaded()) observed(items()); });
    try {
      expect(loaded()).toBe(false);
      tail.resolve(page([]));
      await vi.waitFor(() => expect(observed).toHaveBeenCalledWith([]));
      expect(loaded()).toBe(true);
    } finally {
      unsubscribe();
      await harness.runtime.stop();
    }
  });

  it('fills a seq gap before replaying live rows and drops already covered events', async () => {
    const after = deferred<Record<string, unknown>>();
    const harness = createHarness({ timelinePage: (_id, options) => options.direction === 'tail' ? page([entry(1)]) : after.promise });
    await harness.runtime.start();
    await openConversation(harness);
    try {
      harness.emitTimeline(AGENT_ID, live(4));
      harness.emitTimeline(AGENT_ID, live(4, 'duplicate 4'));
      harness.emitTimeline(AGENT_ID, live(3, 'duplicate 3'));
      harness.emitTimeline(AGENT_ID, live(2, 'duplicate 2'));
      expect(items().map((item) => item.id)).toEqual(['m-1']);
      after.resolve(page([entry(2), entry(3)]));
      await vi.waitFor(() => expect(items().map((item) => item.id)).toEqual(['m-1', 'm-2', 'm-3', 'm-4']));
      harness.emitTimeline(AGENT_ID, live(1, 'old duplicate'));
      expect(items()).toMatchObject([1, 2, 3, 4].map((seq) => ({ text: 'row ' + seq })));
      expect(harness.timelineRefetchCalls.at(-1)?.options).toMatchObject({ direction: 'after', cursor: { seq: 1 } });
    } finally {
      await harness.runtime.stop();
    }
  });

  it('advances the cursor for ignored live rows without waiting for a catch-up', async () => {
    const harness = createHarness({ timelinePage: () => page([entry(1)]) });
    await harness.runtime.start();
    await openConversation(harness);
    try {
      harness.emitTimeline(AGENT_ID, { ...live(2), event: { type: 'timeline', provider: 'provider-1',
        item: { type: 'plugin', id: 'plugin-row', pluginId: 'plugin', kind: 'status', version: 1, data: null } } });
      harness.emitTimeline(AGENT_ID, live(3));
      expect(harness.timelineRefetchCalls).toHaveLength(1);
      expect(items().map((item) => item.id)).toEqual(['m-1', 'm-3']);
    } finally {
      await harness.runtime.stop();
    }
  });

  it('retries from the tail after an initial failure without accepting an unbacked high cursor', async () => {
    const first = deferred<Record<string, unknown>>();
    let calls = 0;
    const harness = createHarness({ timelinePage: () => ++calls === 1 ? first.promise : page([entry(1)]) });
    await harness.runtime.start();
    await openConversation(harness);
    try {
      harness.emitTimeline(AGENT_ID, live(999));
      first.reject(new Error('offline'));
      await vi.waitFor(() => expect(useApp.getState().timelineErrors[AGENT_ID]).toBe(true));
      expect(items()).toEqual([]);
      harness.runtime.retryOpenTimeline(AGENT_ID);
      await vi.waitFor(() => expect(items()).toMatchObject([{ id: 'm-1' }]));
      expect(harness.timelineRefetchCalls.map((call) => call.options.direction)).toEqual(['tail', 'tail']);
    } finally {
      await harness.runtime.stop();
    }
  });

  it.each(['live', 'page'])('applies a same-epoch rewind from %s and persists the deletion', async (source) => {
    const retirement = { seq: 4, retireFromSeq: 2 };
    const harness = createHarness({ timelinePage: (_id, options) => options.direction === 'tail'
      ? page([entry(1), entry(2), entry(3)])
      : page([], {
        window: { minSeq: 1, maxSeq: 4 },
        ...(source === 'page' ? { retirements: [retirement], startCursor: { seq: 4 }, endCursor: { seq: 4 } } : {}),
      }) });
    await harness.runtime.start();
    await openConversation(harness);
    try {
      expect(items()).toHaveLength(3);
      if (source === 'live') {
        harness.emitTimeline(AGENT_ID, { agentId: AGENT_ID, event: { type: 'rewind', epoch: 'epoch-1', ...retirement } });
        expect(items().map((item) => item.id)).toEqual(['m-1']);
      } else harness.emitTimeline(AGENT_ID, restored);
      await vi.waitFor(() => expect(items().map((item) => item.id)).toEqual(['m-1']));
      await settle();
      harness.emitTimeline(AGENT_ID, live(3));
      harness.emitTimeline(AGENT_ID, live(5));
      expect(items().map((item) => item.id)).toEqual(['m-1', 'm-5']);
    } finally {
      await harness.runtime.stop();
    }
    const writes = vi.mocked(harness.cache.putTimelineSnapshot).mock.calls;
    const persisted = writes.at(-1)?.[1].map((item) => item.id) ?? [];
    expect(persisted).toContain('m-1');
    expect(persisted).not.toContain('m-2');
    expect(persisted).not.toContain('m-3');
    const deltas = vi.mocked(harness.cache.putTimelineChanges).mock.calls.flatMap((call) => call[1].map((item) => item.id));
    expect([...persisted, ...deltas]).toContain('m-5');
  });

  it('rebuilds an empty delta with a rewound window and ignores a staler in-flight before page', async () => {
    const before = deferred<Record<string, unknown>>();
    let rewound = false;
    const harness = createHarness({ timelinePage: (_id, options) => {
      if (options.direction === 'before') return before.promise;
      if (options.direction === 'after') return page([], { window: { minSeq: 0, maxSeq: 0, nextSeq: 1 } });
      return rewound ? page([]) : page([entry(3), entry(4)], { hasOlder: true });
    } });
    await harness.runtime.start();
    await openConversation(harness);
    try {
      const loading = harness.runtime.loadOlder(AGENT_ID);
      expect(harness.timelineRefetchCalls.at(-1)?.options.direction).toBe('before');
      rewound = true;
      harness.emitTimeline(AGENT_ID, restored);
      await vi.waitFor(() => expect(items()).toEqual([]));
      expect(harness.timelineRefetchCalls.map((call) => call.options.direction)).toEqual(['tail', 'before', 'after', 'tail']);
      before.resolve(page([entry(2)]));
      await loading;
      expect(items()).toEqual([]);
    } finally {
      await harness.runtime.stop();
    }
  });

  it('runs a second calibration for subscription_restored received during refetch', async () => {
    const tail = deferred<Record<string, unknown>>();
    const harness = createHarness({ timelinePage: (_id, options) => options.direction === 'tail' ? tail.promise : page([entry(2)]) });
    await harness.runtime.start();
    await openConversation(harness);
    try {
      harness.emitTimeline(AGENT_ID, restored);
      expect(harness.timelineRefetchCalls).toHaveLength(1);
      tail.resolve(page([entry(1)]));
      await vi.waitFor(() => expect(items().map((item) => item.id)).toEqual(['m-1', 'm-2']));
      expect(harness.timelineRefetchCalls[1]?.options).toMatchObject({ direction: 'after', cursor: { seq: 1 } });
      expect(harness.refreshCalls).toContain(AGENT_ID);
    } finally {
      await harness.runtime.stop();
    }
  });

  it('keeps the loaded history cursor after persisting more than 300 items', async () => {
    const makeEntries = (start: number, end: number) => Array.from({ length: end - start + 1 }, (_, at) => entry(start + at));
    const window = { minSeq: 1, maxSeq: 400 };
    const harness = createHarness({ timelinePage: (_id, options) => {
      if (options.direction === 'tail') return page(makeEntries(101, 400), { window, hasOlder: true });
      const end = (options.cursor as { seq: number }).seq - 1;
      const start = Math.max(1, end - 79);
      return page(makeEntries(start, end), { window, hasOlder: start > 1, hasNewer: true });
    } });
    vi.mocked(harness.cache.putTimelineSnapshot).mockResolvedValue({ epoch: 'epoch-1', minSeq: 101, maxSeq: 400, hasOlder: true, hasNewer: false });
    await harness.runtime.start();
    await openConversation(harness);
    try {
      await harness.runtime.loadOlder(AGENT_ID);
      expect(items()).toHaveLength(380);
      harness.runtime.setAppFocused(false);
      await vi.waitFor(() => expect(harness.cache.putTimelineSnapshot).toHaveBeenCalled());
      expect(vi.mocked(harness.cache.putTimelineSnapshot).mock.calls[0]?.[1][0]?.id).toBe('m-21');
      await harness.runtime.loadOlder(AGENT_ID);
      expect(harness.timelineRefetchCalls.at(-1)?.options).toMatchObject({ direction: 'before', cursor: { seq: 21 } });
      expect(items()).toHaveLength(400);
      expect(items()[0]?.id).toBe('m-1');
    } finally {
      await harness.runtime.stop();
    }
  });

  it('merges concurrent memory changes over the hydrated cache and keeps one confirmed user message', async () => {
    const reading = deferred<TimelineItem[]>();
    const harness = createHarness();
    vi.mocked(harness.cache.readTimeline).mockReturnValue(reading.promise);
    await harness.runtime.start();
    useApp.getState().open(AGENT_ID);
    try {
      await vi.waitFor(() => expect(harness.cache.readTimeline).toHaveBeenCalledWith(AGENT_ID));
      useApp.getState().replaceTimeline(AGENT_ID, [
        { kind: 'assistant', id: 'shared', text: 'newest', createdAt: 2, seqRange: { epoch: 'epoch-1', start: 1, end: 3 } },
        { kind: 'user', id: 'local', clientMessageId: 'local', text: 'sent', createdAt: 3, sendStatus: 'sending' },
      ]);
      reading.resolve([
        { kind: 'assistant', id: 'shared', text: 'old', createdAt: 2, seqRange: { epoch: 'epoch-1', start: 1, end: 2 } },
        { kind: 'user', id: 'local', clientMessageId: 'local', messageId: 'remote', text: 'sent', createdAt: 3,
          seqRange: { epoch: 'epoch-1', start: 4, end: 4 } },
      ]);
      await vi.waitFor(() => expect(items()).toMatchObject([{ text: 'newest' }, { id: 'local', messageId: 'remote' }]));
      expect(items()[1]).not.toHaveProperty('sendStatus');
    } finally {
      await harness.runtime.stop();
    }
  });

  it('immediately drops a delivered queue item and does not resurrect it on a stale queue update', async () => {
    const harness = createHarness({ agentMessageQueue: true });
    await harness.runtime.start();
    await openConversation(harness);
    try {
      const queued = { id: 'q1', text: 'queued', state: 'dispatching', sender: { kind: 'user' } };
      harness.emitQueue([queued]);
      expect(useApp.getState().queues[AGENT_ID]).toHaveLength(1);
      const delivered = { ...live(1), event: { type: 'timeline', provider: 'provider-1',
        item: { type: 'user_message', text: 'queued', clientMessageId: 'q1', messageId: 'server-q1' } } };
      harness.emitTimeline(AGENT_ID, delivered);
      harness.emitTimeline(AGENT_ID, delivered);
      expect(items()).toMatchObject([{ kind: 'user', id: 'q1' }]);
      expect(useApp.getState().queues[AGENT_ID]).toBeUndefined();
      harness.emitQueue([{ ...queued, state: 'queued' }]);
      expect(useApp.getState().queues[AGENT_ID]).toBeUndefined();
    } finally {
      await harness.runtime.stop();
    }
  });

  it('does not end a newer active turn when a cancel request finishes late', async () => {
    const old = agent(AGENT_ID, { status: 'running', updatedAt: timestamp, activeTurn: { turnId: 'old', startedAt: timestamp } });
    const harness = createHarness({ agents: [old] });
    const canceled = deferred<undefined>();
    vi.mocked(harness.daemonClient.cancelAgent).mockReturnValue(canceled.promise);
    await harness.runtime.start();
    await openConversation(harness);
    try {
      const request = harness.runtime.cancel(AGENT_ID);
      harness.emitAgentUpdate({ ...old, activeTurn: { turnId: 'new', startedAt: timestamp } });
      canceled.resolve(undefined);
      await request;
      expect(useApp.getState().conversations[AGENT_ID]?.status).toBe('running');
      expect(items().some((item) => item.kind === 'turn_end' && item.turnId === 'new')).toBe(false);
    } finally {
      await harness.runtime.stop();
    }
  });

  it.each([0, Date.UTC(2050, 0, 1)])('uses activeTurn rather than the device clock (%s) after cancel', async (now) => {
    const running = agent(AGENT_ID, { status: 'running', updatedAt: timestamp, activeTurn: { turnId: 'old', startedAt: timestamp } });
    const harness = createHarness({ now: () => now, agents: [running] });
    await harness.runtime.start();
    await openConversation(harness);
    try {
      await harness.runtime.cancel(AGENT_ID);
      harness.emitAgentUpdate(running);
      expect(useApp.getState().conversations[AGENT_ID]?.status).toBe('idle');
      harness.emitAgentUpdate({ ...running, activeTurn: { turnId: 'new', startedAt: timestamp } });
      expect(useApp.getState().conversations[AGENT_ID]?.status).toBe('running');
      harness.emitAgentUpdate({ ...running, activeTurn: null });
      expect(useApp.getState().conversations[AGENT_ID]?.status).toBe('idle');
    } finally {
      await harness.runtime.stop();
    }
  });
});

describe('live timeline batching', () => {
  const chunk = (seq: number, text: string) => ({
    agentId: AGENT_ID,
    timestamp: `2025-01-02T00:00:0${seq}.000Z`,
    epoch: 'epoch-1',
    seq,
    event: { type: 'timeline', provider: 'provider-1', item: { type: 'assistant_message', messageId: 'live-1', text } },
  });
  const lifecycle = (type: string, timestamp: string) => ({
    agentId: AGENT_ID,
    timestamp,
    event: { type, provider: 'provider-1', turnId: 'turn-1' },
  });

  it('merges chunks buffered in one frame into a single store write', async () => {
    const flush = manualFlush();
    const harness = createHarness({ scheduleFlush: flush.schedule });
    await harness.runtime.start();
    await openConversation(harness);
    await settle();
    const before = useApp.getState().conversations[AGENT_ID]!.items;
    const itemWrites: number[] = [];
    const unsubscribe = useApp.subscribe((state, previous) => {
      if (state.conversations[AGENT_ID]?.items !== previous.conversations[AGENT_ID]?.items) {
        itemWrites.push(state.conversations[AGENT_ID]!.items.length);
      }
    });
    for (let seq = 1; seq <= 5; seq += 1) harness.emitTimeline(AGENT_ID, chunk(seq, `chunk-${seq} `));
    // Only one flush is scheduled and the store stays unchanged until it runs.
    expect(useApp.getState().conversations[AGENT_ID]!.items).toBe(before);
    expect(itemWrites).toHaveLength(0);
    expect(flush.pendingCount()).toBe(1);

    flush.run();
    unsubscribe();
    const items = useApp.getState().conversations[AGENT_ID]!.items;
    expect(itemWrites).toHaveLength(1);
    expect(items.map((item) => item.id)).toEqual(['live-1']);
    expect(items[0]).toMatchObject({
      kind: 'assistant',
      text: 'chunk-1 chunk-2 chunk-3 chunk-4 chunk-5 ',
      streaming: true,
      seqRange: { epoch: 'epoch-1', start: 1, end: 5 },
    });
    await harness.runtime.stop();
  });

  it('flushes buffered chunks before turn_completed and keeps the turn end row last', async () => {
    const flush = manualFlush();
    const harness = createHarness({ scheduleFlush: flush.schedule });
    await harness.runtime.start();
    await openConversation(harness);
    harness.emitTimeline(AGENT_ID, lifecycle('turn_started', '2025-01-02T00:00:00.000Z'));
    for (let seq = 1; seq <= 3; seq += 1) harness.emitTimeline(AGENT_ID, chunk(seq, `chunk-${seq} `));
    expect(flush.pendingCount()).toBe(1);

    harness.emitTimeline(AGENT_ID, lifecycle('turn_completed', '2025-01-02T00:00:02.000Z'));
    expect(flush.pendingCount()).toBe(0);
    const items = useApp.getState().conversations[AGENT_ID]!.items;
    expect(items[0]).toMatchObject({ kind: 'assistant', text: 'chunk-1 chunk-2 chunk-3 ', streaming: false });
    expect(items.at(-1)).toMatchObject({ kind: 'turn_end', status: 'completed' });
    expect(useApp.getState().conversations[AGENT_ID]!.status).toBe('idle');
    await harness.runtime.stop();
  });

  it('appends a permission row after the already buffered text', async () => {
    const flush = manualFlush();
    const harness = createHarness({ scheduleFlush: flush.schedule });
    await harness.runtime.start();
    await openConversation(harness);
    harness.emitTimeline(AGENT_ID, chunk(1, 'need to write a file'));
    expect(flush.pendingCount()).toBe(1);

    harness.emitTimeline(AGENT_ID, {
      agentId: AGENT_ID,
      timestamp: '2025-01-02T00:00:02.000Z',
      event: {
        type: 'permission_requested',
        provider: 'provider-1',
        request: { id: 'permission-1', provider: 'provider-1', name: 'write', kind: 'tool' },
      },
    });
    const items = useApp.getState().conversations[AGENT_ID]!.items;
    expect(items.map((item) => item.kind)).toEqual(['assistant', 'permission']);
    expect(items[0]).toMatchObject({ text: 'need to write a file' });
    expect(useApp.getState().conversations[AGENT_ID]!.status).toBe('permission');
    await harness.runtime.stop();
  });

  it('keeps buffered text when cancel arrives before the frame flush', async () => {
    const flush = manualFlush();
    const harness = createHarness({ scheduleFlush: flush.schedule });
    await harness.runtime.start();
    await openConversation(harness);
    harness.emitTimeline(AGENT_ID, lifecycle('turn_started', '2025-01-02T00:00:00.000Z'));
    harness.emitTimeline(AGENT_ID, chunk(1, 'first '));
    harness.emitTimeline(AGENT_ID, chunk(2, 'second'));
    expect(flush.pendingCount()).toBe(1);

    await harness.runtime.cancel(AGENT_ID);
    const items = useApp.getState().conversations[AGENT_ID]!.items;
    expect(items[0]).toMatchObject({ kind: 'assistant', text: 'first second', streaming: false });
    expect(items.at(-1)).toMatchObject({ kind: 'turn_end', status: 'canceled' });
    await harness.runtime.stop();
  });

  it('drops the buffered chunks when the conversation is removed', async () => {
    const flush = manualFlush();
    const harness = createHarness({ scheduleFlush: flush.schedule });
    await harness.runtime.start();
    await openConversation(harness);
    harness.emitTimeline(AGENT_ID, chunk(1, 'ghost text'));
    expect(flush.pendingCount()).toBe(1);
    vi.mocked(harness.cache.putConversation).mockClear();

    for (const listener of harness.agentDirectoryListeners) listener({ kind: 'remove', agentId: AGENT_ID });
    expect(useApp.getState().conversations[AGENT_ID]).toBeUndefined();
    // Cancelling the timer prevents a late flush from recreating the conversation.
    expect(flush.pendingCount()).toBe(0);
    flush.run();
    expect(useApp.getState().conversations[AGENT_ID]).toBeUndefined();
    expect(harness.cache.putConversation).not.toHaveBeenCalled();
    await harness.runtime.stop();
  });
});


describe('streaming conversations are not persisted by the timer', () => {
  beforeEach(() => resetStore());
  afterEach(() => resetStore());

  const OTHER_ID = '55555555-5555-4555-8555-555555555555';
  const chunk = (seq: number, text: string, agentId = AGENT_ID) => ({
    agentId,
    timestamp: `2025-01-02T00:00:0${seq}.000Z`,
    epoch: 'epoch-1',
    seq,
    event: { type: 'timeline', provider: 'provider-1', item: { type: 'assistant_message', messageId: 'live-1', text } },
  });
  const lifecycle = (type: string, timestamp: string) => ({
    agentId: AGENT_ID,
    timestamp,
    event: { type, provider: 'provider-1', turnId: 'turn-1' },
  });
  /** Non-streaming live tool call. */
  const toolRow = (seq: number, agentId = AGENT_ID) => ({
    agentId,
    timestamp: `2025-01-02T00:00:1${seq}.000Z`,
    epoch: 'epoch-1',
    seq,
    event: {
      type: 'timeline',
      provider: 'provider-1',
      item: { type: 'tool_call', callId: 'call-1', name: 'shell', status: 'completed', detail: { type: 'shell', command: 'npm test' } },
    },
  });

  /** Open a session and clear writes caused by opening it. */
  async function preparedHarness(agents: PaseoAgent[] = [agent()]) {
    const harness = createHarness({ agents });
    await harness.runtime.start();
    useApp.getState().open(AGENT_ID);
    await settle();
    await vi.advanceTimersByTimeAsync(250);
    vi.mocked(harness.cache.putTimelineChanges).mockClear();
    vi.mocked(harness.cache.putTimelineSnapshot).mockClear();
    vi.mocked(harness.cache.putConversation).mockClear();
    return harness;
  }

  it('only treats live assistant/thinking rows as streaming', () => {
    expect(hasStreamingItems([])).toBe(false);
    expect(hasStreamingItems([{ kind: 'assistant', id: 'a', createdAt: 0, text: 'done' }])).toBe(false);
    expect(hasStreamingItems([{ kind: 'assistant', id: 'a', createdAt: 0, text: 'live', streaming: true }])).toBe(true);
    expect(hasStreamingItems([{ kind: 'thinking', id: 't', createdAt: 0, text: 'live', done: false }])).toBe(true);
    expect(hasStreamingItems([{ kind: 'thinking', id: 't', createdAt: 0, text: 'done', done: true }])).toBe(false);
    expect(hasStreamingItems([{ kind: 'tool', id: 'tool:1', createdAt: 0, tool: 'shell', title: { text: 'npm test' }, status: 'running' }])).toBe(false);
  });

  it('skips every write for a conversation that keeps streaming', async () => {
    vi.useFakeTimers();
    try {
      const harness = await preparedHarness();
      for (let seq = 1; seq <= 20; seq += 1) {
        harness.emitTimeline(AGENT_ID, chunk(seq, `chunk-${seq} `));
        await vi.advanceTimersByTimeAsync(100);
      }
      expect(harness.cache.putTimelineChanges).not.toHaveBeenCalled();
      expect(harness.cache.putTimelineSnapshot).not.toHaveBeenCalled();
      expect(harness.cache.putConversation).not.toHaveBeenCalledWith(expect.objectContaining({ id: AGENT_ID }));
      await harness.runtime.stop();
    } finally {
      vi.useRealTimers();
    }
  });

  it('writes the finished text and the cursor when the turn completes', async () => {
    vi.useFakeTimers();
    try {
      const harness = await preparedHarness();
      harness.emitTimeline(AGENT_ID, lifecycle('turn_started', '2025-01-02T00:00:00.000Z'));
      for (let seq = 1; seq <= 3; seq += 1) {
        harness.emitTimeline(AGENT_ID, chunk(seq, `chunk-${seq} `));
        await vi.advanceTimersByTimeAsync(300);
      }
      expect(harness.cache.putTimelineChanges).not.toHaveBeenCalled();

      harness.emitTimeline(AGENT_ID, lifecycle('turn_completed', '2025-01-02T00:00:02.000Z'));
      await vi.waitFor(() => expect(harness.cache.putTimelineChanges).toHaveBeenCalledWith(
        AGENT_ID,
        expect.arrayContaining([
          expect.objectContaining({ kind: 'assistant', text: 'chunk-1 chunk-2 chunk-3 ', streaming: false }),
          expect.objectContaining({ kind: 'turn_end' }),
        ]),
        expect.objectContaining({ maxSeq: 3 }),
        false,
        expect.anything(),
      ));
      await harness.runtime.stop();
    } finally {
      vi.useRealTimers();
    }
  });

  it('flushes streaming rows when the app goes to the background', async () => {
    vi.useFakeTimers();
    try {
      const harness = await preparedHarness();
      harness.emitTimeline(AGENT_ID, chunk(1, 'chunk-1 '));
      harness.emitTimeline(AGENT_ID, chunk(2, 'chunk-2 '));
      await vi.advanceTimersByTimeAsync(500);
      expect(harness.cache.putTimelineChanges).not.toHaveBeenCalled();

      harness.runtime.setAppFocused(false);
      await vi.waitFor(() => expect(harness.cache.putTimelineChanges).toHaveBeenCalledWith(
        AGENT_ID,
        expect.arrayContaining([expect.objectContaining({ kind: 'assistant', text: 'chunk-1 chunk-2 ', streaming: true })]),
        expect.objectContaining({ maxSeq: 2 }),
      ));
      await harness.runtime.stop();
    } finally {
      vi.useRealTimers();
    }
  });

  it('flushes the streaming conversation when the active conversation changes', async () => {
    vi.useFakeTimers();
    try {
      const harness = await preparedHarness([agent(), agent(OTHER_ID, { title: 'Other' })]);
      harness.emitTimeline(AGENT_ID, chunk(1, 'chunk-1 '));
      await vi.advanceTimersByTimeAsync(500);
      expect(harness.cache.putTimelineChanges).not.toHaveBeenCalled();

      useApp.getState().open(OTHER_ID);
      await vi.waitFor(() => expect(harness.cache.putTimelineChanges).toHaveBeenCalledWith(
        AGENT_ID,
        expect.arrayContaining([expect.objectContaining({ kind: 'assistant', text: 'chunk-1 ', streaming: true })]),
        expect.objectContaining({ maxSeq: 1 }),
      ));
      await harness.runtime.stop();
    } finally {
      vi.useRealTimers();
    }
  });

  it('still persists a conversation that is not streaming on the 250ms timer', async () => {
    vi.useFakeTimers();
    try {
      const harness = await preparedHarness([agent(), agent(OTHER_ID, { title: 'Other' })]);
      // Switch sessions and finish the explicit flush triggered by the switch.
      useApp.getState().open(OTHER_ID);
      await settle();
      await vi.advanceTimersByTimeAsync(250);
      vi.mocked(harness.cache.putTimelineChanges).mockClear();

      // OTHER_ID receives a static tool row while AGENT_ID streams.
      harness.emitTimeline(OTHER_ID, toolRow(1, OTHER_ID));
      harness.emitTimeline(AGENT_ID, chunk(1, 'chunk-1 '));
      await vi.advanceTimersByTimeAsync(250);

      await vi.waitFor(() => expect(harness.cache.putTimelineChanges).toHaveBeenCalledWith(
        OTHER_ID,
        expect.arrayContaining([expect.objectContaining({ kind: 'tool', id: 'tool:call-1' })]),
        expect.objectContaining({ maxSeq: 1 }),
      ));
      expect(harness.cache.putTimelineChanges).not.toHaveBeenCalledWith(AGENT_ID, expect.anything(), expect.anything());
      await harness.runtime.stop();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('startup warmup', () => {
  beforeEach(() => resetStore());
  afterEach(() => resetStore());

  const WARM_1 = 'warm-1';
  const WARM_2 = 'warm-2';
  const WARM_3 = 'warm-3';
  const FOURTH = 'warm-4';
  const OTHER_WS = 'other-workspace';
  const WITH_ITEMS = 'with-items';

  function warmAgents(): PaseoAgent[] {
    return [
      agent(WITH_ITEMS, { updatedAt: '2025-01-01T09:00:00.000Z' }),
      agent(WARM_1, { updatedAt: '2025-01-01T08:00:00.000Z' }),
      agent(WARM_2, { updatedAt: '2025-01-01T07:00:00.000Z' }),
      agent(WARM_3, { updatedAt: '2025-01-01T06:00:00.000Z' }),
      agent(FOURTH, { updatedAt: '2025-01-01T05:00:00.000Z' }),
      agent(OTHER_WS, { workspaceId: 'workspace-2', updatedAt: '2025-01-01T08:30:00.000Z' }),
    ];
  }

  function readIds(harness: ReturnType<typeof createHarness>): string[] {
    return vi.mocked(harness.cache.readTimeline).mock.calls.map(([id]) => id as string);
  }

  it('prefetches the three most recent empty conversations of the current workspace', async () => {
    const harness = createHarness({
      agents: warmAgents(),
      workspaces: [workspace, { ...workspace, id: 'workspace-2', name: 'Other' }],
    });
    vi.mocked(harness.cache.readTimeline).mockImplementation(async (id: string) => [
      { kind: 'user', id: `cached-${id}`, createdAt: 1, text: 'cached question' },
    ]);
    await harness.runtime.start();
    useApp.getState().setContext(SERVER_ID, 'workspace-1');
    useApp.getState().replaceTimeline(WITH_ITEMS, [
      { kind: 'assistant', id: 'already-loaded', createdAt: 1, text: 'loaded' },
    ]);
    expect(harness.warmupDelays()).toEqual([800]);

    harness.runWarmup();
    await vi.waitFor(() => expect(readIds(harness)).toHaveLength(3));
    await settle();

    // Read only the three latest empty sessions here, sequentially by descending updatedAt.
    expect(readIds(harness)).toEqual([WARM_1, WARM_2, WARM_3]);
    for (const id of [WARM_1, WARM_2, WARM_3]) {
      expect(useApp.getState().conversations[id]?.items.map((item) => item.id)).toEqual([`cached-${id}`]);
    }
    expect(useApp.getState().conversations[FOURTH]?.items).toHaveLength(0);
    expect(useApp.getState().conversations[OTHER_WS]?.items).toHaveLength(0);
    expect(useApp.getState().conversations[WITH_ITEMS]?.items.map((item) => item.id)).toEqual(['already-loaded']);
    // Warmup must not affect LRU access order.
    expect(harness.cache.touchTimeline).not.toHaveBeenCalled();
    await harness.runtime.stop();
  });

  it('reads a conversation only once when it is opened during the prefetch', async () => {
    const harness = createHarness({ agents: [agent(AGENT_ID)] });
    const gate = deferred<void>();
    vi.mocked(harness.cache.readTimeline).mockImplementation(async () => {
      await gate.promise;
      return [{ kind: 'user', id: 'cached-u', createdAt: 1, text: 'cached question' }];
    });
    await harness.runtime.start();
    useApp.getState().setContext(SERVER_ID, 'workspace-1');
    harness.runWarmup();
    await settle();

    useApp.getState().open(AGENT_ID);
    await settle();
    gate.resolve();
    await vi.waitFor(() => expect(useApp.getState().conversations[AGENT_ID]?.items.map((item) => item.id)).toEqual(['cached-u']));
    expect(readIds(harness).filter((id) => id === AGENT_ID)).toHaveLength(1);
    await harness.runtime.stop();
  });

  it('keeps live rows that arrive during the prefetch, in order', async () => {
    const harness = createHarness({ agents: [agent(AGENT_ID)] });
    const gate = deferred<void>();
    let reads = 0;
    vi.mocked(harness.cache.readTimeline).mockImplementation(async () => {
      reads += 1;
      // Read an empty page on open, then stall warmup to simulate a concurrent live item.
      if (reads === 1) return [];
      await gate.promise;
      return [
        { kind: 'user', id: 'cached-u', createdAt: 1, text: 'cached question' },
        { kind: 'assistant', id: 'cached-a', createdAt: 2, text: 'cached answer' },
      ];
    });
    await harness.runtime.start();
    useApp.getState().setContext(SERVER_ID, 'workspace-1');
    useApp.getState().open(AGENT_ID);
    await settle();
    expect(readIds(harness)).toEqual([AGENT_ID]);
    expect(useApp.getState().conversations[AGENT_ID]?.items).toHaveLength(0);

    harness.runWarmup();
    await settle();
    expect(harness.timelineListeners.get(AGENT_ID)?.size).toBe(1);
    harness.emitTimeline(AGENT_ID, {
      agentId: AGENT_ID,
      timestamp: '2025-01-02T00:00:01.000Z',
      epoch: 'epoch-1',
      seq: 1,
      event: { type: 'timeline', provider: 'provider-1', item: { type: 'assistant_message', messageId: 'live-1', text: 'live text' } },
    });
    expect(useApp.getState().conversations[AGENT_ID]?.items.map((item) => item.id)).toEqual(['live-1']);

    gate.resolve();
    await vi.waitFor(() => expect(useApp.getState().conversations[AGENT_ID]?.items.map((item) => item.id))
      .toEqual(['cached-u', 'cached-a', 'live-1']));
    expect(useApp.getState().conversations[AGENT_ID]?.items.at(-1)).toMatchObject({ text: 'live text', streaming: true });
    await harness.runtime.stop();
  });

  it('does not prefetch after the runtime stopped', async () => {
    const harness = createHarness({ agents: warmAgents() });
    await harness.runtime.start();
    useApp.getState().setContext(SERVER_ID, 'workspace-1');
    await harness.runtime.stop();
    expect(harness.warmupDelays()).toHaveLength(0);

    harness.runWarmup();
    await settle();
    expect(harness.cache.readTimeline).not.toHaveBeenCalled();
  });
});

describe('foreground resync, idle reconciliation and the watchdog', () => {
  beforeEach(() => resetStore());
  afterEach(() => resetStore());

  const chunk = (seq: number, text: string) => ({
    agentId: AGENT_ID,
    timestamp: `2025-01-02T00:00:0${seq}.000Z`,
    epoch: 'epoch-1',
    seq,
    event: { type: 'timeline', provider: 'provider-1', item: { type: 'assistant_message', messageId: 'live-1', text } },
  });
  const lifecycle = (type: string, timestamp: string) => ({
    agentId: AGENT_ID,
    timestamp,
    event: { type, provider: 'provider-1', turnId: 'turn-1' },
  });

  /** Adjustable clock and manual task queue for the watchdog. */
  function clockHarness(options: { agents?: PaseoAgent[] } = {}) {
    const state = { now: Date.parse('2025-01-02T00:00:00.000Z') };
    const tasks: { callback: () => void; delay: number }[] = [];
    const harness = createHarness({
      ...(options.agents ? { agents: options.agents } : {}),
      now: () => state.now,
      scheduleTask: (callback, delayMs) => {
        const entry = { callback, delay: delayMs };
        tasks.push(entry);
        return () => {
          const at = tasks.indexOf(entry);
          if (at >= 0) tasks.splice(at, 1);
        };
      },
    });
    return {
      harness,
      advance(ms: number) {
        state.now += ms;
      },
      /** Dequeue and run the most recently scheduled timer as if due. */
      runLatest(): number | undefined {
        const task = tasks.pop();
        task?.callback();
        return task?.delay;
      },
      delays: () => tasks.map((task) => task.delay),
    };
  }

  it('refreshes the open conversation and catches up the timeline when the app comes back', async () => {
    const clock = clockHarness();
    const { harness } = clock;
    await harness.runtime.start();
    await openConversation(harness);
    harness.emitTimeline(AGENT_ID, lifecycle('turn_started', '2025-01-02T00:00:00.000Z'));
    harness.emitTimeline(AGENT_ID, chunk(1, 'half written '));
    expect(useApp.getState().conversations[AGENT_ID]?.status).toBe('running');
    expect(useApp.getState().conversations[AGENT_ID]?.items.at(-1)).toMatchObject({ streaming: true });

    harness.runtime.setAppFocused(false);
    // A background turn ended without an event. Only the agent snapshot reflects it.
    harness.agentSnapshots.set(AGENT_ID, agent(AGENT_ID, { status: 'idle', updatedAt: '2025-01-02T00:10:00.000Z' }));
    clock.advance(60_000);
    const refetches = harness.timelineRefetchCalls.length;

    harness.runtime.setAppFocused(true);
    await vi.waitFor(() => expect(useApp.getState().conversations[AGENT_ID]?.status).toBe('idle'));
    expect(harness.refreshCalls).toContain(AGENT_ID);
    // Finalize streams without adding a turn_end that could duplicate the projected page.
    expect(useApp.getState().conversations[AGENT_ID]?.items.at(-1)).toMatchObject({ streaming: false });
    expect(useApp.getState().conversations[AGENT_ID]?.items.some((item) => item.kind === 'turn_end')).toBe(false);
    // Fetch the current timeline again from its cursor.
    await vi.waitFor(() => expect(harness.timelineRefetchCalls.length).toBeGreaterThan(refetches));
    await harness.runtime.stop();
  });

  it('reconciles the agent snapshot when a timeline subscription is restored', async () => {
    const harness = createHarness();
    await harness.runtime.start();
    await openConversation(harness);
    harness.emitTimeline(AGENT_ID, lifecycle('turn_started', '2025-01-02T00:00:00.000Z'));
    expect(useApp.getState().conversations[AGENT_ID]?.status).toBe('running');

    harness.agentSnapshots.set(AGENT_ID, agent(AGENT_ID, { status: 'idle', updatedAt: '2025-01-02T00:05:00.000Z' }));
    harness.emitTimeline(AGENT_ID, { agentId: AGENT_ID, subscriptionId: 'sub-1', event: { type: 'subscription_restored' } });

    await vi.waitFor(() => expect(useApp.getState().conversations[AGENT_ID]?.status).toBe('idle'));
    expect(harness.refreshCalls).toContain(AGENT_ID);
    await harness.runtime.stop();
  });

  it('ignores a stale running snapshot that arrives after the turn finished locally', async () => {
    const harness = createHarness();
    await harness.runtime.start();
    await openConversation(harness);
    harness.emitTimeline(AGENT_ID, lifecycle('turn_started', '2025-01-02T00:00:00.000Z'));
    harness.emitTimeline(AGENT_ID, lifecycle('turn_completed', '2025-01-02T00:00:02.000Z'));
    expect(useApp.getState().conversations[AGENT_ID]?.status).toBe('idle');

    // Late deltas at or before finalization cannot restore running status.
    harness.emitAgentUpdate(agent(AGENT_ID, { status: 'running', updatedAt: '2025-01-02T00:00:01.000Z' }));
    expect(useApp.getState().conversations[AGENT_ID]?.status).toBe('idle');

    // Only a newer running snapshot starts a new turn.
    harness.emitAgentUpdate(agent(AGENT_ID, { status: 'running', updatedAt: '2025-01-02T00:00:09.000Z' }));
    expect(useApp.getState().conversations[AGENT_ID]?.status).toBe('running');
    // Ignore older snapshots to prevent status rollback.
    harness.emitAgentUpdate(agent(AGENT_ID, { status: 'idle', updatedAt: '2025-01-02T00:00:05.000Z' }));
    expect(useApp.getState().conversations[AGENT_ID]?.status).toBe('running');
    await harness.runtime.stop();
  });

  it('finalizes streaming rows when a snapshot flips the conversation to idle', async () => {
    const harness = createHarness();
    await harness.runtime.start();
    await openConversation(harness);
    harness.emitTimeline(AGENT_ID, lifecycle('turn_started', '2025-01-02T00:00:00.000Z'));
    harness.emitTimeline(AGENT_ID, chunk(1, 'streaming '));
    expect(useApp.getState().conversations[AGENT_ID]?.items.at(-1)).toMatchObject({ streaming: true });

    harness.emitAgentUpdate(agent(AGENT_ID, { status: 'idle', updatedAt: '2025-01-01T12:00:00.000Z' }));

    const conversation = useApp.getState().conversations[AGENT_ID]!;
    expect(conversation.status).toBe('idle');
    expect(conversation.items.find((item) => item.kind === 'assistant')).toMatchObject({ streaming: false });
    await harness.runtime.stop();
  });

  it('pulls an agent snapshot when a running conversation goes 30 seconds without events', async () => {
    const clock = clockHarness();
    const { harness } = clock;
    await harness.runtime.start();
    await openConversation(harness);
    harness.emitTimeline(AGENT_ID, lifecycle('turn_started', '2025-01-02T00:00:00.000Z'));
    expect(clock.delays()).toContain(30_000);

    // Keep the snapshot running so an idle watchdog response cannot change the status immediately.
    harness.agentSnapshots.set(AGENT_ID, agent(AGENT_ID, { status: 'running', updatedAt: '2025-01-02T00:00:10.000Z' }));
    const refreshes = harness.refreshCalls.length;

    // An event arrived within 30 seconds. Reset the timer without fetching.
    clock.advance(20_000);
    harness.emitTimeline(AGENT_ID, chunk(1, 'still working '));
    clock.advance(5_000);
    expect(clock.runLatest()).toBe(30_000);
    await settle();
    expect(harness.refreshCalls.length).toBe(refreshes);
    expect(clock.delays()).toContain(30_000);

    // After another 30 seconds of silence, fetch once.
    clock.advance(30_000);
    clock.runLatest();
    await vi.waitFor(() => expect(harness.refreshCalls.length).toBeGreaterThan(refreshes));
    expect(harness.refreshCalls.at(-1)).toBe(AGENT_ID);
    await harness.runtime.stop();
  });

  it('does not run the watchdog once the turn is over', async () => {
    const clock = clockHarness();
    const { harness } = clock;
    await harness.runtime.start();
    await openConversation(harness);
    harness.emitTimeline(AGENT_ID, lifecycle('turn_started', '2025-01-02T00:00:00.000Z'));
    expect(clock.delays()).toContain(30_000);

    harness.emitTimeline(AGENT_ID, lifecycle('turn_completed', '2025-01-02T00:00:02.000Z'));
    expect(useApp.getState().conversations[AGENT_ID]?.status).toBe('idle');
    expect(clock.delays()).not.toContain(30_000);
    await harness.runtime.stop();
  });

  it('throttles foreground refreshes to at most one every two seconds', async () => {
    const clock = clockHarness();
    const { harness } = clock;
    await harness.runtime.start();
    await openConversation(harness);
    harness.agentSnapshots.set(AGENT_ID, agent(AGENT_ID, { status: 'idle', updatedAt: '2025-01-02T00:05:00.000Z' }));

    harness.runtime.setAppFocused(true);
    await vi.waitFor(() => expect(harness.refreshCalls.length).toBe(1));

    clock.advance(1_000);
    harness.runtime.setAppFocused(true);
    await settle();
    expect(harness.refreshCalls).toHaveLength(1);

    clock.advance(2_000);
    harness.runtime.setAppFocused(true);
    await vi.waitFor(() => expect(harness.refreshCalls).toHaveLength(2));
    await harness.runtime.stop();
  });

  it('sends question answers keyed by header and the selected action id', async () => {
    const harness = createHarness();
    await harness.runtime.start();
    await openConversation(harness);

    await harness.runtime.respondToPermission(AGENT_ID, 'permission-q', {
      behavior: 'allow',
      answers: { Library: 'zod', Extras: 'a, b' },
    });
    expect(harness.permissionResponse).toHaveBeenLastCalledWith({
      requestId: 'permission-q',
      response: { behavior: 'allow', updatedInput: { answers: { Library: 'zod', Extras: 'a, b' } } },
    });

    await harness.runtime.respondToPermission(AGENT_ID, 'permission-action', { behavior: 'deny', actionId: 'dismiss' });
    expect(harness.permissionResponse).toHaveBeenLastCalledWith({
      requestId: 'permission-action',
      response: { behavior: 'deny', interrupt: false, selectedActionId: 'dismiss' },
    });
    await harness.runtime.stop();
  });
});

describe('leftover compaction rows and stale running status', () => {
  beforeEach(() => resetStore());
  afterEach(() => resetStore());

  const lifecycle = (type: string, timestamp: string) => ({
    agentId: AGENT_ID,
    timestamp,
    event: { type, provider: 'provider-1', turnId: 'turn-1' },
  });

  it('finishes a leftover compaction row when the snapshot flips the turn to idle', async () => {
    const harness = createHarness();
    await harness.runtime.start();
    await openConversation(harness);
    harness.emitTimeline(AGENT_ID, lifecycle('turn_started', '2025-01-02T00:00:00.000Z'));
    harness.emitTimeline(AGENT_ID, {
      agentId: AGENT_ID,
      timestamp: '2025-01-02T00:00:01.000Z',
      epoch: 'epoch-1',
      seq: 1,
      event: { type: 'timeline', provider: 'provider-1', item: { type: 'compaction', status: 'loading' } },
    });
    expect(useApp.getState().conversations[AGENT_ID]?.items.find((item) => item.kind === 'tool')).toMatchObject({
      status: 'running',
      title: { key: 'tool.title.compacting' },
    });

    // Only the snapshot reports completion after a lost event.
    harness.emitAgentUpdate(agent(AGENT_ID, { status: 'idle', updatedAt: '2025-01-01T12:00:00.000Z' }));

    expect(useApp.getState().conversations[AGENT_ID]?.status).toBe('idle');
    expect(useApp.getState().conversations[AGENT_ID]?.items.find((item) => item.kind === 'tool')).toMatchObject({
      status: 'done',
      title: { key: 'tool.title.compacted' },
    });
    await harness.runtime.stop();
  });

  it('does not restore a stale running status through currentStatus after a failed send', async () => {
    const harness = createHarness();
    await harness.runtime.start();
    await openConversation(harness);
    // The directory still shows running but predates local finalization.
    harness.emitAgentUpdate(agent(AGENT_ID, { status: 'running', updatedAt: '2025-01-02T00:00:01.000Z' }));
    expect(useApp.getState().conversations[AGENT_ID]?.status).toBe('running');
    harness.emitTimeline(AGENT_ID, lifecycle('turn_completed', '2025-01-02T00:00:02.000Z'));
    expect(useApp.getState().conversations[AGENT_ID]?.status).toBe('idle');

    // On send failure, currentStatus must ignore stale running data in host.agents.
    const realRef = vi.mocked(harness.api.agents.ref).getMockImplementation()!;
    vi.mocked(harness.api.agents.ref).mockImplementation((input) => {
      const handle = realRef(input);
      return { ...handle, send: async () => { throw new Error('send_failed'); } } as typeof handle;
    });
    await expect(harness.runtime.send(AGENT_ID, 'hello')).rejects.toThrow('send_failed');
    expect(useApp.getState().conversations[AGENT_ID]?.status).toBe('idle');
    await harness.runtime.stop();
  });
});
