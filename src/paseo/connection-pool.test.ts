import { Buffer } from 'buffer';
import { describe, expect, it, vi } from 'vitest';

import {
  PaseoConnectionPool,
  type ConnectionPoolClient,
  type ConnectionPoolClock,
  type PairHostInput,
} from './connection-pool';
import { CredentialVault, type SecureKeyValueStore, type StoredHostCredential } from './credentials';
import { bindConnectionPoolLifecycle } from './lifecycle';

const TEST_KEY = Buffer.alloc(32, 3).toString('base64');
const START_TIME = Date.parse('2026-01-01T00:00:00.000Z');

class MemorySecureStore implements SecureKeyValueStore {
  private readonly values = new Map<string, string>();
  async getItem(key: string) { return this.values.get(key) ?? null; }
  async setItem(key: string, value: string) { this.values.set(key, value); }
  async deleteItem(key: string) { this.values.delete(key); }
}

class TestClock implements ConnectionPoolClock {
  private id = 0;
  private time = START_TIME;
  readonly intervals = new Map<ReturnType<typeof setInterval>, () => void>();
  readonly timeouts = new Map<ReturnType<typeof setTimeout>, () => void>();
  now() { return this.time; }
  advance(ms: number) { this.time += ms; }
  setInterval(callback: () => void, _delayMs: number) {
    const handle = ++this.id as unknown as ReturnType<typeof setInterval>;
    this.intervals.set(handle, callback);
    return handle;
  }
  clearInterval(handle: ReturnType<typeof setInterval>) { this.intervals.delete(handle); }
  setTimeout(callback: () => void, _delayMs: number) {
    const handle = ++this.id as unknown as ReturnType<typeof setTimeout>;
    this.timeouts.set(handle, callback);
    return handle;
  }
  clearTimeout(handle: ReturnType<typeof setTimeout>) { this.timeouts.delete(handle); }
  tickIntervals() { for (const callback of [...this.intervals.values()]) callback(); }
}

class FakeClient implements ConnectionPoolClient {
  private state: ReturnType<ConnectionPoolClient['getConnectionState']> = { status: 'idle' };
  private readonly listeners = new Set<(state: ReturnType<ConnectionPoolClient['getConnectionState']>) => void>();
  isConnected = false;
  lastError: string | null = null;
  helloRejection: ConnectionPoolClient['helloRejection'] = null;
  connectCalls = 0;
  closeCalls = 0;
  ensureCalls: { verify?: boolean }[] = [];
  heartbeats: Parameters<ConnectionPoolClient['sendHeartbeat']>[0][] = [];
  serverInfo: { serverId: string; hostname: string | null } | null = null;
  hostname: string | null = '电脑名称';
  failReason: string | null = null;
  connectBarrier: Promise<void> | null = null;
  mismatchedIdentity = false;
  private livenessRttMs: number | null = 17;

  async connect() {
    this.connectCalls += 1;
    this.setState({ status: 'connecting', attempt: 0 });
    if (this.connectBarrier) await this.connectBarrier;
    if (this.failReason) {
      this.helloRejection = { reason: this.failReason, accepts: ['password'] };
      this.lastError = this.failReason;
      this.setState({ status: 'disconnected', reason: this.failReason });
      throw new Error(this.failReason);
    }
    this.isConnected = true;
    this.serverInfo = {
      serverId: this.mismatchedIdentity ? 'srv_wrong_identity' : this.serverIdFromUrl,
      hostname: this.hostname,
    };
    this.setState({ status: 'connected' });
  }

  private serverIdFromUrl = '';
  setExpectedServerId(serverId: string) { this.serverIdFromUrl = serverId; }

  async close() {
    this.closeCalls += 1;
    this.isConnected = false;
    this.setState({ status: 'disposed' });
  }

  ensureConnected(options?: { verify?: boolean }) { this.ensureCalls.push(options ?? {}); }
  getConnectionState() { return this.state; }
  subscribeConnectionStatus(listener: (state: ReturnType<ConnectionPoolClient['getConnectionState']>) => void) {
    this.listeners.add(listener);
    listener(this.state);
    return () => this.listeners.delete(listener);
  }
  getLastServerInfoMessage() { return this.serverInfo; }
  getLastLivenessRttMs() { return this.livenessRttMs; }
  sendHeartbeat(params: Parameters<ConnectionPoolClient['sendHeartbeat']>[0]) { this.heartbeats.push(params); }

  reconnect() {
    this.isConnected = false;
    this.setState({ status: 'disconnected', reason: 'network', nextRetryAt: new Date(START_TIME + 30_000).toISOString() });
  }

  private setState(state: ReturnType<ConnectionPoolClient['getConnectionState']>) {
    this.state = state;
    for (const listener of this.listeners) listener(state);
  }
}

function offer(overrides: Record<string, unknown> = {}) {
  return {
    v: 2,
    serverId: 'srv_pool_01',
    daemonPublicKeyB64: TEST_KEY,
    relay: { endpoint: 'relay.paseo.sh:443', useTls: true },
    ...overrides,
  };
}

function link(payload: unknown) {
  return `https://app.paseo.sh/#offer=${Buffer.from(JSON.stringify(payload)).toString('base64url')}`;
}

function pairingInput(overrides: Partial<PairHostInput> = {}): PairHostInput {
  return { link: link(offer()), ...overrides };
}

function hostCredential(
  serverId: string,
  displayName = serverId,
  nameSource: StoredHostCredential['nameSource'] = 'user',
): StoredHostCredential {
  return {
    version: 1,
    recordId: `record_${serverId.replace(/[^a-z0-9]/gi, '')}`,
    displayName,
    nameSource,
    serverId,
    daemonPublicKeyB64: TEST_KEY,
    relay: { endpoint: 'relay.paseo.sh:443', useTls: true },
    minimumSecurityMode: 'protected',
    createdAt: new Date(START_TIME).toISOString(),
    updatedAt: new Date(START_TIME).toISOString(),
  };
}

function poolHarness(initial: StoredHostCredential[] = []) {
  const clock = new TestClock();
  const vault = new CredentialVault(new MemorySecureStore(), () => `record_id_${Math.random().toString(36).slice(2, 10)}`);
  const clients: FakeClient[] = [];
  const createClient = vi.fn((options) => {
    const client = new FakeClient();
    client.setExpectedServerId(options.credential.serverId);
    clients.push(client);
    return client;
  });
  const pool = new PaseoConnectionPool({
    vault,
    identity: { getOrCreate: async () => 'cid_pool_test' },
    createClient,
    clock,
  });
  const seed = async () => {
    for (const credential of initial) {
      await vault.saveHost({ displayName: credential.displayName, nameSource: credential.nameSource, offer: {
        v: 2,
        serverId: credential.serverId,
        daemonPublicKeyB64: credential.daemonPublicKeyB64,
        relay: credential.relay,
        minimumSecurityMode: 'protected',
      } });
    }
  };
  return { pool, vault, clients, createClient, clock, seed };
}

describe('PaseoConnectionPool', () => {
  it('starts one persistent client per saved host and coalesces concurrent startup', async () => {
    const harness = poolHarness([hostCredential('srv_host_01'), hostCredential('srv_host_02')]);
    await harness.seed();

    await Promise.all([harness.pool.start(), harness.pool.start(), harness.pool.start()]);

    expect(harness.createClient).toHaveBeenCalledTimes(2);
    expect(harness.clients.map((client) => client.connectCalls)).toEqual([1, 1]);
    expect(harness.pool.getSnapshot().hosts.map((host) => host.phase)).toEqual(['online', 'online']);
    expect(harness.pool.getSnapshot().hosts.map((host) => host.livenessRttMs)).toEqual([17, 17]);
    expect(harness.clock.intervals.size).toBe(2);
  });

  it('cleans up clients if startup fails after partially creating runtimes', async () => {
    const harness = poolHarness([hostCredential('srv_host_01'), hostCredential('srv_host_02')]);
    await harness.seed();
    const first = new FakeClient();
    first.setExpectedServerId('srv_host_01');
    harness.createClient
      .mockImplementationOnce(() => {
        harness.clients.push(first);
        return first;
      })
      .mockImplementationOnce(() => {
        throw new Error('factory failed');
      });

    await expect(harness.pool.start()).rejects.toThrow('Failed to initialize Paseo connection pool');
    expect(first.closeCalls).toBe(1);
    expect(harness.pool.getClient('srv_host_01')).toBeNull();
    expect(harness.pool.getSnapshot()).toMatchObject({ status: 'error', hosts: [] });
  });

  it('reports reconnect timing, stops heartbeats offline, and resumes on reconnect', async () => {
    const harness = poolHarness([hostCredential('srv_host_01')]);
    await harness.seed();
    await harness.pool.start();
    const client = harness.clients[0]!;
    expect(client.heartbeats).toHaveLength(1);

    client.reconnect();
    expect(harness.pool.getSnapshot().hosts[0]).toMatchObject({
      phase: 'reconnecting',
      errorCode: 'offline',
      nextRetryAt: new Date(START_TIME + 30_000).toISOString(),
    });
    const heartbeatCount = client.heartbeats.length;
    harness.clock.tickIntervals();
    expect(client.heartbeats).toHaveLength(heartbeatCount);

    await client.connect();
    expect(harness.pool.getSnapshot().hosts[0]?.phase).toBe('online');
    expect(client.heartbeats).toHaveLength(heartbeatCount + 1);
  });

  it('sends bounded 15-second heartbeats with only the focused host agent id', async () => {
    const harness = poolHarness([hostCredential('srv_host_01'), hostCredential('srv_host_02')]);
    await harness.seed();
    await harness.pool.start();
    harness.pool.setFocusedAgent('srv_host_02', 'agent_02');

    expect(harness.clients[0]?.heartbeats.at(-1)?.focusedAgentId).toBeNull();
    expect(harness.clients[1]?.heartbeats.at(-1)?.focusedAgentId).toBe('agent_02');
    harness.clock.advance(15_000);
    harness.clock.tickIntervals();
    expect(harness.clients.every((client) => client.heartbeats.length === 3)).toBe(true);
    expect(harness.clients[1]?.heartbeats.at(-1)).toMatchObject({
      deviceType: 'mobile',
      focusedAgentId: 'agent_02',
      appVisible: true,
      lastActivityAt: new Date(START_TIME).toISOString(),
    });
  });

  it('bypasses SDK backoff on foreground and network restoration only', async () => {
    const harness = poolHarness([hostCredential('srv_host_01')]);
    await harness.seed();
    await harness.pool.start();
    const client = harness.clients[0]!;

    harness.pool.setNetworkAvailable(false);
    harness.pool.setNetworkAvailable(true);
    expect(client.ensureCalls).toEqual([{ verify: true }]);
    harness.pool.setAppVisible(false);
    expect(client.ensureCalls).toHaveLength(1);
    harness.pool.setAppVisible(true);
    expect(client.ensureCalls).toEqual([{ verify: true }, { verify: true }]);
    expect(client.heartbeats.at(-1)?.appVisible).toBe(true);
  });

  it('only persists a new host after the protected handshake confirms its identity', async () => {
    const harness = poolHarness();
    const saved = await harness.pool.pair(pairingInput());

    expect(saved.serverId).toBe('srv_pool_01');
    expect(saved.displayName).toBe('电脑名称');
    expect(saved.nameSource).toBe('auto');
    expect(harness.clients).toHaveLength(2); // one-shot probe + persistent runtime
    expect(harness.clients[0]?.closeCalls).toBe(1);
    expect(harness.clients[0]?.connectCalls).toBe(1);
    expect(harness.clients[1]?.connectCalls).toBe(1);
    expect(harness.pool.getSnapshot().hosts.map((host) => host.phase)).toEqual(['online']);
  });

  it('falls back to the server id when the paired daemon reports no hostname', async () => {
    const harness = poolHarness();
    const probe = new FakeClient();
    probe.setExpectedServerId('srv_pool_01');
    probe.hostname = null;
    harness.createClient.mockImplementationOnce(() => {
      harness.clients.push(probe);
      return probe;
    });

    const saved = await harness.pool.pair(pairingInput());

    expect(saved).toMatchObject({ displayName: 'srv_pool_01', nameSource: 'auto' });
  });

  it('keeps a user-chosen name when the same host is paired again', async () => {
    const harness = poolHarness([hostCredential('srv_pool_01', '我的工作站', 'user')]);
    await harness.seed();
    await harness.pool.start();

    const saved = await harness.pool.pair(pairingInput());

    expect(saved).toMatchObject({ displayName: '我的工作站', nameSource: 'user' });
    await expect(harness.vault.getHost('srv_pool_01')).resolves.toMatchObject({
      displayName: '我的工作站',
    });
  });

  it('refreshes an automatically named host from server_info and publishes the name', async () => {
    const harness = poolHarness([hostCredential('srv_pool_01', 'srv_pool_01', 'auto')]);
    await harness.seed();
    await harness.pool.start();
    const client = harness.clients[0]!;
    // Start with serverId from the link until the connection supplies the hostname.
    await vi.waitFor(() => expect(harness.pool.getSnapshot().hosts[0]?.displayName).toBe('电脑名称'));

    const published: (string | undefined)[] = [];
    harness.pool.subscribe(() => published.push(harness.pool.getSnapshot().hosts[0]?.displayName));
    client.hostname = '家里的小主机';
    client.reconnect();
    await client.connect();

    await vi.waitFor(() => expect(harness.pool.getSnapshot().hosts[0]?.displayName).toBe('家里的小主机'));
    expect(published).toContain('家里的小主机');
    await expect(harness.vault.getHost('srv_pool_01')).resolves.toMatchObject({
      displayName: '家里的小主机',
      nameSource: 'auto',
    });
  });

  it('never overwrites a user name with the daemon hostname', async () => {
    const harness = poolHarness([hostCredential('srv_pool_01', '我的工作站', 'user')]);
    await harness.seed();
    await harness.pool.start();
    const client = harness.clients[0]!;

    client.hostname = '电脑真名';
    client.reconnect();
    await client.connect();

    expect(harness.pool.getSnapshot().hosts[0]?.displayName).toBe('我的工作站');
    await expect(harness.vault.getHost('srv_pool_01')).resolves.toMatchObject({
      displayName: '我的工作站',
      nameSource: 'user',
    });
  });

  it('stops refreshing an automatic name after the user renames the host', async () => {
    const harness = poolHarness([hostCredential('srv_pool_01', 'srv_pool_01', 'auto')]);
    await harness.seed();
    await harness.pool.start();
    const client = harness.clients[0]!;
    await vi.waitFor(() => expect(harness.pool.getSnapshot().hosts[0]?.displayName).toBe('电脑名称'));
    await harness.pool.renameHost('srv_pool_01', '我的工作站');

    client.hostname = '电脑真名';
    client.reconnect();
    await client.connect();

    expect(harness.pool.getSnapshot().hosts[0]?.displayName).toBe('我的工作站');
  });

  it('does not resurrect a host when server_info arrives while it is being removed', async () => {
    const harness = poolHarness([hostCredential('srv_pool_01', 'srv_pool_01', 'auto')]);
    await harness.seed();
    await harness.pool.start();
    const client = harness.clients[0]!;
    await vi.waitFor(() => expect(harness.pool.getSnapshot().hosts[0]?.displayName).toBe('电脑名称'));

    client.hostname = '迟到的名字';
    const connected = client.connect();
    const removed = harness.pool.removeHost('srv_pool_01');
    await connected;
    await expect(removed).resolves.toBe(true);

    await expect(harness.vault.getHost('srv_pool_01')).resolves.toBeNull();
    expect(harness.pool.getSnapshot().hosts).toEqual([]);
  });

  it('does not persist rejected passwords or an identity-mismatched daemon', async () => {
    const harness = poolHarness();
    const rejected = new FakeClient();
    rejected.setExpectedServerId('srv_pool_01');
    rejected.failReason = 'password_required';
    harness.createClient.mockImplementationOnce(() => {
      harness.clients.push(rejected);
      return rejected;
    });

    await expect(harness.pool.pair(pairingInput())).rejects.toMatchObject({
      code: 'password_required',
    });
    await expect(harness.vault.listHosts()).resolves.toEqual([]);
    expect(rejected.closeCalls).toBe(1);

    const mismatchHarness = poolHarness();
    const mismatch = new FakeClient();
    mismatch.setExpectedServerId('srv_pool_01');
    mismatch.mismatchedIdentity = true;
    mismatchHarness.createClient.mockImplementationOnce(() => {
      mismatchHarness.clients.push(mismatch);
      return mismatch;
    });
    await expect(mismatchHarness.pool.pair(pairingInput())).rejects.toMatchObject({
      code: 'identity_mismatch',
    });
    await expect(mismatchHarness.vault.listHosts()).resolves.toEqual([]);
    expect(mismatch.closeCalls).toBe(1);
  });

  it('requires explicit confirmation for changed keys before opening a probe', async () => {
    const saved = hostCredential('srv_pool_01');
    const harness = poolHarness([saved]);
    await harness.seed();
    await harness.pool.start();
    const existingClientCount = harness.createClient.mock.calls.length;
    const changedLink = link(offer({ daemonPublicKeyB64: Buffer.alloc(32, 4).toString('base64') }));

    await expect(harness.pool.pair({ link: changedLink })).rejects.toMatchObject({
      code: 'confirmation_required',
    });
    expect(harness.createClient).toHaveBeenCalledTimes(existingClientCount);
    await expect(harness.pool.pair({ link: changedLink, allowConnectionChange: true })).resolves.toBeDefined();
    expect(harness.createClient).toHaveBeenCalledTimes(existingClientCount + 2);
  });

  it('cancels an in-flight probe, closes it, and never persists credentials', async () => {
    const harness = poolHarness();
    let releaseProbe: () => void = () => undefined;
    const probe = new FakeClient();
    probe.setExpectedServerId('srv_pool_01');
    probe.connectBarrier = new Promise<void>((resolve) => {
      releaseProbe = resolve;
    });
    harness.createClient.mockImplementationOnce(() => {
      harness.clients.push(probe);
      return probe;
    });

    const controller = new AbortController();
    const pairing = harness.pool.pair(pairingInput(), { signal: controller.signal });
    await vi.waitFor(() => expect(probe.connectCalls).toBe(1));
    controller.abort();

    await expect(pairing).rejects.toMatchObject({ name: 'AbortError' });
    expect(probe.closeCalls).toBeGreaterThanOrEqual(1);
    await expect(harness.vault.listHosts()).resolves.toEqual([]);
    releaseProbe();
  });

  it('does not persist a probe that finishes after the runtime was stopped', async () => {
    const harness = poolHarness();
    let releaseProbe: () => void = () => undefined;
    const probe = new FakeClient();
    probe.setExpectedServerId('srv_pool_01');
    probe.connectBarrier = new Promise<void>((resolve) => {
      releaseProbe = resolve;
    });
    harness.createClient.mockImplementationOnce(() => {
      harness.clients.push(probe);
      return probe;
    });

    const pairing = harness.pool.pair(pairingInput());
    await vi.waitFor(() => expect(probe.connectCalls).toBe(1));
    await harness.pool.stop();
    releaseProbe();

    await expect(pairing).rejects.toMatchObject({ code: 'runtime_stopped' });
    await expect(harness.vault.listHosts()).resolves.toEqual([]);
    expect(probe.closeCalls).toBe(1);
  });

  it('stops and removes a host connection after credentials are deleted', async () => {
    const harness = poolHarness([hostCredential('srv_host_01')]);
    await harness.seed();
    await harness.pool.start();
    const client = harness.clients[0]!;

    await expect(harness.pool.removeHost('srv_host_01')).resolves.toBe(true);
    expect(client.closeCalls).toBe(1);
    expect(harness.pool.getClient('srv_host_01')).toBeNull();
    expect(harness.pool.getSnapshot().hosts).toEqual([]);
    await expect(harness.vault.listHosts()).resolves.toEqual([]);
  });

  it('serializes concurrent pair attempts for the same server identity', async () => {
    const harness = poolHarness();
    await Promise.all([harness.pool.pair(pairingInput()), harness.pool.pair(pairingInput())]);
    expect(harness.pool.getSnapshot().hosts).toHaveLength(1);
    expect(harness.pool.getSnapshot().hosts[0]?.serverId).toBe('srv_pool_01');
    expect(harness.clients.filter((client) => client.getConnectionState().status !== 'disposed')).toHaveLength(1);
  });
});

describe('bindConnectionPoolLifecycle', () => {
  it('forwards active/network changes and removes both native subscriptions', () => {
    let appListener: ((state: 'active' | 'background') => void) | null = null;
    let networkListener: ((state: { isConnected?: boolean }) => void) | null = null;
    const appRemove = vi.fn();
    const networkRemove = vi.fn();
    const appState = {
      currentState: 'background' as const,
      addEventListener: (_type: 'change', listener: (state: 'active' | 'background') => void) => {
        appListener = listener;
        return { remove: appRemove };
      },
    };
    const network = {
      isConnected: false,
      addEventListener: (listener: (state: { isConnected?: boolean }) => void) => {
        networkListener = listener;
        return { remove: networkRemove };
      },
    };
    const pool = { setAppVisible: vi.fn(), setNetworkAvailable: vi.fn() };
    const dispose = bindConnectionPoolLifecycle(pool, appState, network);

    expect(pool.setAppVisible).toHaveBeenCalledWith(false);
    expect(pool.setNetworkAvailable).toHaveBeenCalledWith(false);
    expect(appListener).not.toBeNull();
    expect(networkListener).not.toBeNull();
    (appListener as unknown as (state: 'active' | 'background') => void)('active');
    (networkListener as unknown as (state: { isConnected?: boolean }) => void)({ isConnected: true });
    expect(pool.setAppVisible).toHaveBeenLastCalledWith(true);
    expect(pool.setNetworkAvailable).toHaveBeenLastCalledWith(true);

    dispose();
    expect(appRemove).toHaveBeenCalledOnce();
    expect(networkRemove).toHaveBeenCalledOnce();
  });
});
