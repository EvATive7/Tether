import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PaseoAgent, PaseoApi, PaseoWorkspace } from '@getpaseo/client';

import { PaseoDataRuntime, type DataRuntimeDependencies } from './data-runtime';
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
  /** 覆盖 timeline.refetch 的返回值（参数为 agentId 与请求选项）。 */
  timelinePage?: (agentId: string, options: Record<string, unknown>) => Record<string, unknown>;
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
  const daemonClient = {
    updateAgent: vi.fn(async () => undefined),
    setAgentModel: vi.fn(async () => undefined),
    setAgentThinkingOption: vi.fn(async () => undefined),
    setAgentMode: vi.fn(async () => undefined),
    cancelAgent: vi.fn(async () => undefined),
  };
  const archiveAgent = vi.fn(async () => ({ archivedAt: '2025-01-02T00:00:00.000Z' }));
  const permissionResponse = vi.fn(async () => undefined);
  const initialAgents = options.agents ?? [agent()];
  const agentSnapshots = new Map<string, PaseoAgent>(initialAgents.map((entry) => [entry.id, entry]));
  const agentDirectoryListeners = new Set<(update: unknown) => void>();
  const handleListeners = new Map<string, Set<(update: unknown) => void>>();
  const timelineListeners = new Map<string, Set<(event: unknown) => void>>();
  const timelineRefetchCalls: { agentId: string; options: Record<string, unknown> }[] = [];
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
      refresh: async () => ({ agent: current, project: null }),
      subscribe: (listener: (update: unknown) => void) => {
        localHandleListeners.add(listener);
        return () => localHandleListeners.delete(listener);
      },
      timeline: {
        refetch: async (refetchOptions: Record<string, unknown> = {}) => {
          timelineRefetchCalls.push({ agentId: id, options: refetchOptions });
          if (options.timelinePage) return options.timelinePage(id, refetchOptions);
          return {
            epoch: 'epoch-1',
            entries: [],
            window: { minSeq: 0, maxSeq: 0, nextSeq: 1 },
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

  const api = {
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
    now: () => Date.parse('2025-01-02T00:00:00.000Z'),
    uuid: () => '33333333-3333-4333-8333-333333333333',
  });

  return {
    runtime,
    pool,
    cache,
    api,
    daemonClient,
    archiveAgent,
    permissionResponse,
    createCalls,
    workspaceCreateCalls,
    sends,
    agentSnapshots,
    focusedAgentCalls,
    timelineListeners,
    timelineRefetchCalls,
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
    hostId: '',
    workspaceByHost: {},
    activeId: null,
    draftConfig: { provider: '', modelId: '', thinkingId: '', modeId: '' },
    cachedConfigByHost: {},
    settings: { theme: 'system', haptics: true, language: 'system' },
  });
}

describe('PaseoDataRuntime integration', () => {
  beforeEach(() => resetStore());
  afterEach(() => resetStore());

  it('coalesces concurrent permission responses and releases the lock after failure', async () => {
    const harness = createHarness();
    await harness.runtime.start();

    let rejectResponse!: (error: Error) => void;
    const rejectedResponse = new Promise<undefined>((_, reject) => { rejectResponse = reject; });
    vi.mocked(harness.permissionResponse).mockReturnValueOnce(rejectedResponse);
    const first = harness.runtime.respondToPermission(AGENT_ID, 'permission-1', true);
    const duplicate = harness.runtime.respondToPermission(AGENT_ID, 'permission-1', false);
    expect(harness.permissionResponse).toHaveBeenCalledTimes(1);
    expect(harness.permissionResponse).toHaveBeenCalledWith({
      requestId: 'permission-1',
      response: { behavior: 'allow' },
    });

    const firstResults = Promise.allSettled([first, duplicate]);
    rejectResponse(new Error('host_offline'));
    expect((await firstResults).map((result) => result.status)).toEqual(['rejected', 'rejected']);

    vi.mocked(harness.permissionResponse).mockResolvedValueOnce(undefined);
    await harness.runtime.respondToPermission(AGENT_ID, 'permission-1', true);
    expect(harness.permissionResponse).toHaveBeenCalledTimes(2);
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
      await vi.waitFor(() => expect(harness.cache.putTimelineChanges).toHaveBeenCalledOnce());
      expect(harness.cache.putTimelineChanges).toHaveBeenCalledWith(
        AGENT_ID,
        expect.arrayContaining([expect.objectContaining({ id: 'live-1' }), expect.objectContaining({ id: 'live-2' })]),
        expect.objectContaining({ minSeq: 0, maxSeq: 2 }),
      );
      expect(harness.cache.putTimelineSnapshot).not.toHaveBeenCalled();
      await harness.runtime.stop();
    } finally {
      vi.useRealTimers();
    }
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

    await harness.runtime.respondToPermission(AGENT_ID, 'permission-2', true);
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
      seq: 4,
      event: { type: 'timeline', provider: 'provider-1', item: { type: 'assistant_message', messageId: 'm-4', text: 'one' } },
    });
    harness.emitTimeline(AGENT_ID, {
      agentId: AGENT_ID,
      timestamp: '2025-01-02T00:00:01.000Z',
      epoch: 'epoch-1',
      seq: 9,
      event: { type: 'timeline', provider: 'provider-1', item: { type: 'assistant_message', messageId: 'm-9', text: 'two' } },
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
    // 只是改显示名，不应触发目录重新同步。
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

    // 新 agent 绑定当前选中的工作区，而不是只给 cwd 让 daemon 另建一个工作区记录。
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
    await harness.runtime.persistSettings({ theme: 'light', haptics: true });
    await starting;
    await harness.runtime.start();

    expect(useApp.getState().settings).toEqual({ theme: 'light', haptics: true, language: 'system' });
    expect(harness.cache.putPreference).toHaveBeenCalledWith('settings:theme', 'light');
    expect(harness.cache.putPreference).toHaveBeenCalledWith('settings:haptics', true);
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
    const harness = createHarness({ preferences: { 'settings:theme': 'dark', 'settings:haptics': false } });
    await harness.runtime.start();
    expect(useApp.getState().settings).toEqual({ theme: 'dark', haptics: false, language: 'system' });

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
      // 旧 cursor 的 minSeq 指向已经被裁剪掉的位置
      cursors: { [AGENT_ID]: { epoch: 'epoch-1', minSeq: 1, maxSeq: 200, hasOlder: false, hasNewer: false } },
      preferences: {},
    });
    // SQLite 里只剩从 seq 200 开始的行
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
    // v2 旧数据没有 seqRange，cursor 不可信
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
            window: { minSeq: 10 + afterCalls, maxSeq: 10 + afterCalls },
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
