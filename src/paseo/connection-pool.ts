import type { ValidatedPairingOffer } from './pairing';
import { parsePairingLink } from './pairing';
import type {
  ClientIdentityStore,
  CredentialVault,
  StoredHostCredential,
} from './credentials';
import { CredentialVaultError, hostNameSource } from './credentials';
import type { MobileClientOptions, MobileDaemonClient } from './sdk';

const HEARTBEAT_INTERVAL_MS = 15_000;
const IMMEDIATE_HEARTBEAT_THROTTLE_MS = 5_000;
const PAIRING_TIMEOUT_MS = 12_000;

type ClientConnectionState = ReturnType<MobileDaemonClient['getConnectionState']>;
type IntervalHandle = ReturnType<typeof setInterval>;
type TimeoutHandle = ReturnType<typeof setTimeout>;

export interface ConnectionPoolClient {
  readonly isConnected: boolean;
  readonly lastError: string | null;
  readonly helloRejection: {
    readonly reason: string;
    readonly accepts: readonly string[];
    readonly message?: string;
  } | null;
  connect(): Promise<void>;
  close(): Promise<void>;
  ensureConnected(options?: { verify?: boolean }): void;
  getConnectionState(): ClientConnectionState;
  subscribeConnectionStatus(listener: (state: ClientConnectionState) => void): () => void;
  getLastServerInfoMessage(): { serverId: string; hostname: string | null } | null;
  getLastLivenessRttMs(): number | null;
  sendHeartbeat(params: {
    deviceType: 'mobile';
    focusedAgentId: string | null;
    focusedTerminalId: string | null;
    lastActivityAt: string;
    appVisible: boolean;
    appVisibilityChangedAt: string;
  }): void;
}

export interface ConnectionPoolClock {
  now(): number;
  setInterval(callback: () => void, delayMs: number): IntervalHandle;
  clearInterval(handle: IntervalHandle): void;
  setTimeout(callback: () => void, delayMs: number): TimeoutHandle;
  clearTimeout(handle: TimeoutHandle): void;
}

export type HostConnectionPhase =
  | 'idle'
  | 'connecting'
  | 'online'
  | 'reconnecting'
  | 'auth_required'
  | 'refused'
  | 'offline';

export type HostConnectionErrorCode =
  | 'password_required'
  | 'incorrect_password'
  | 'incompatible_protocol'
  | 'connection_refused'
  | 'offline'
  | null;

export type HostConnectionSnapshot = {
  serverId: string;
  displayName: string;
  relay: string;
  phase: HostConnectionPhase;
  errorCode: HostConnectionErrorCode;
  nextRetryAt: string | null;
  connectedAt: string | null;
  lastOnlineAt: string | null;
  livenessRttMs: number | null;
  generation: number;
};

export type ConnectionPoolSnapshot = {
  status: 'idle' | 'starting' | 'ready' | 'stopped' | 'error';
  hosts: readonly HostConnectionSnapshot[];
};

export type PairHostInput = {
  link: string;
  password?: string;
  allowConnectionChange?: boolean;
};

export type PairingConnectionErrorCode =
  | 'password_required'
  | 'incorrect_password'
  | 'incompatible_protocol'
  | 'connection_refused'
  | 'identity_mismatch'
  | 'timeout'
  | 'secure_connection_failed'
  | 'runtime_stopped';

export class PairingConnectionError extends Error {
  /** `message` is the stable code; the UI translates it (see `error.<code>` keys). */
  constructor(readonly code: PairingConnectionErrorCode) {
    super(code);
    this.name = 'PairingConnectionError';
  }
}

interface Runtime {
  credential: StoredHostCredential;
  client: ConnectionPoolClient;
  generation: number;
  unsubscribe: () => void;
  heartbeat: IntervalHandle | null;
  connectedAt: string | null;
  lastOnlineAt: string | null;
  snapshot: HostConnectionSnapshot;
}

export type ConnectionPoolDependencies = {
  vault: Pick<
    CredentialVault,
    'listHosts' | 'getHost' | 'saveHost' | 'deleteHost' | 'renameHost' | 'updateAutoDisplayName'
  >;
  identity: Pick<ClientIdentityStore, 'getOrCreate'>;
  createClient(options: MobileClientOptions): ConnectionPoolClient;
  clock?: ConnectionPoolClock;
  appVersion?: string;
  clientInfo?: MobileClientOptions['clientInfo'];
};

const systemClock: ConnectionPoolClock = {
  now: () => Date.now(),
  setInterval: (callback, delayMs) => setInterval(callback, delayMs),
  clearInterval: (handle) => clearInterval(handle),
  setTimeout: (callback, delayMs) => setTimeout(callback, delayMs),
  clearTimeout: (handle) => clearTimeout(handle),
};

export class PaseoConnectionPool {
  private readonly listeners = new Set<() => void>();
  private readonly runtimes = new Map<string, Runtime>();
  private readonly generations = new Map<string, number>();
  private readonly clock: ConnectionPoolClock;
  private order: string[] = [];
  private snapshot: ConnectionPoolSnapshot = { status: 'idle', hosts: [] };
  private startPromise: Promise<void> | null = null;
  private clientId: string | null = null;
  private lifecycleGeneration = 0;
  private mutation: Promise<void> = Promise.resolve();
  private appVisible = true;
  private appVisibilityChangedAtMs: number;
  private lastActivityAtMs: number;
  private lastImmediateHeartbeatAtMs = 0;
  private focusedServerId: string | null = null;
  private focusedAgentId: string | null = null;
  private networkAvailable: boolean | null = null;

  constructor(private readonly deps: ConnectionPoolDependencies) {
    this.clock = deps.clock ?? systemClock;
    this.lastActivityAtMs = this.clock.now();
    this.appVisibilityChangedAtMs = this.lastActivityAtMs;
  }

  getSnapshot(): ConnectionPoolSnapshot {
    return this.snapshot;
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  getClient(serverId: string): MobileDaemonClient | null {
    return (this.runtimes.get(serverId)?.client as MobileDaemonClient | undefined) ?? null;
  }

  async start(): Promise<void> {
    if (this.snapshot.status === 'ready') return;
    if (this.startPromise) return this.startPromise;
    const generation = ++this.lifecycleGeneration;
    this.publish({ status: 'starting', hosts: this.snapshot.hosts });
    const starting = this.startInternal(generation);
    this.startPromise = starting;
    try {
      await starting;
    } finally {
      if (this.startPromise === starting) this.startPromise = null;
    }
  }

  async stop(): Promise<void> {
    ++this.lifecycleGeneration;
    this.startPromise = null;
    const runtimes = [...this.runtimes.values()];
    this.runtimes.clear();
    this.order = [];
    for (const runtime of runtimes) {
      runtime.unsubscribe();
      this.stopHeartbeat(runtime);
    }
    await Promise.all(runtimes.map((runtime) => runtime.client.close().catch(() => undefined)));
    this.publish({ status: 'stopped', hosts: [] });
  }

  async pair(input: PairHostInput, options: { signal?: AbortSignal } = {}): Promise<StoredHostCredential> {
    await this.start();
    const lifecycleGeneration = this.lifecycleGeneration;
    return this.enqueue(async () => {
      throwIfAborted(options.signal);
      if (
        this.snapshot.status !== 'ready' ||
        lifecycleGeneration !== this.lifecycleGeneration
      ) {
        throw new PairingConnectionError('runtime_stopped');
      }
      const offer = parsePairingLink(input.link);
      const existing = await this.deps.vault.getHost(offer.serverId);
      if (existing && connectionChanged(existing, offer) && !input.allowConnectionChange) {
        throw new CredentialVaultError('confirmation_required');
      }

      const clientId = await this.requireClientId();
      const probe = this.deps.createClient({
        credential: {
          serverId: offer.serverId,
          daemonPublicKeyB64: offer.daemonPublicKeyB64,
          relay: offer.relay,
          ...(input.password ? { password: input.password } : {}),
        },
        clientId,
        appVersion: this.deps.appVersion,
        clientInfo: this.deps.clientInfo,
        connectTimeoutMs: 10_000,
        reconnect: { enabled: false },
      });

      let hostname: string | null = null;
      try {
        await this.connectProbe(probe, options.signal);
        const serverInfo = probe.getLastServerInfoMessage();
        if (!serverInfo || serverInfo.serverId !== offer.serverId) {
          throw new PairingConnectionError('identity_mismatch');
        }
        hostname = serverInfo.hostname;
      } catch (error) {
        if (options.signal?.aborted || isAbortError(error)) throw abortError();
        if (error instanceof PairingConnectionError) throw error;
        throw mapProbeError(probe, error);
      } finally {
        await probe.close().catch(() => undefined);
      }
      if (lifecycleGeneration !== this.lifecycleGeneration) {
        throw new PairingConnectionError('runtime_stopped');
      }

      throwIfAborted(options.signal);
      const stored = await this.deps.vault.saveHost(
        {
          // Use serverId until server_info.hostname arrives after connection.
          displayName: normalizeDisplayName(hostname, offer.serverId),
          nameSource: 'auto',
          offer,
          ...(input.password ? { password: input.password } : {}),
        },
        { allowConnectionChange: input.allowConnectionChange, signal: options.signal },
      );
      throwIfAborted(options.signal);
      await this.upsertRuntime(stored);
      return stored;
    });
  }

  async renameHost(serverId: string, name: string): Promise<boolean> {
    await this.start();
    return this.enqueue(async () => {
      const renamed = await this.deps.vault.renameHost(serverId, name);
      if (!renamed) return false;
      const runtime = this.runtimes.get(serverId);
      if (runtime) {
        runtime.credential = renamed;
        runtime.snapshot = { ...runtime.snapshot, displayName: renamed.displayName };
      }
      this.publishReadyHosts();
      return true;
    });
  }

  async removeHost(serverId: string): Promise<boolean> {
    await this.start();
    return this.enqueue(async () => {
      const deleted = await this.deps.vault.deleteHost(serverId);
      if (!deleted) return false;
      const runtime = this.runtimes.get(serverId);
      if (runtime) {
        this.runtimes.delete(serverId);
        this.order = this.order.filter((id) => id !== serverId);
        runtime.unsubscribe();
        this.stopHeartbeat(runtime);
        await runtime.client.close().catch(() => undefined);
      }
      this.publishReadyHosts();
      return true;
    });
  }

  setFocusedAgent(serverId: string | null, agentId: string | null): void {
    if (this.focusedServerId === serverId && this.focusedAgentId === agentId) return;
    this.focusedServerId = serverId;
    this.focusedAgentId = agentId;
    this.recordUserActivity(true);
  }

  recordUserActivity(sendImmediate = false): void {
    const now = this.clock.now();
    this.lastActivityAtMs = now;
    if (!sendImmediate || now - this.lastImmediateHeartbeatAtMs < IMMEDIATE_HEARTBEAT_THROTTLE_MS) {
      return;
    }
    this.lastImmediateHeartbeatAtMs = now;
    this.sendAllHeartbeats();
  }

  setAppVisible(visible: boolean): void {
    if (this.appVisible !== visible) {
      this.appVisible = visible;
      this.appVisibilityChangedAtMs = this.clock.now();
      if (visible) this.lastActivityAtMs = this.appVisibilityChangedAtMs;
    }
    if (visible) this.ensureConnectedAll(true);
    this.sendAllHeartbeats();
  }

  setNetworkAvailable(available: boolean): void {
    const restored = this.networkAvailable === false && available;
    this.networkAvailable = available;
    if (restored) this.ensureConnectedAll(true);
  }

  private async startInternal(generation: number): Promise<void> {
    try {
      const [credentials, clientId] = await Promise.all([
        this.deps.vault.listHosts(),
        this.deps.identity.getOrCreate(),
      ]);
      if (generation !== this.lifecycleGeneration) return;
      this.clientId = clientId;
      this.order = credentials.map((credential) => credential.serverId);
      for (const credential of credentials) this.attachRuntime(credential);
      this.publishReadyHosts();
    } catch {
      if (generation !== this.lifecycleGeneration) return;
      const runtimes = [...this.runtimes.values()];
      this.runtimes.clear();
      this.order = [];
      for (const runtime of runtimes) {
        runtime.unsubscribe();
        this.stopHeartbeat(runtime);
      }
      await Promise.all(runtimes.map((runtime) => runtime.client.close().catch(() => undefined)));
      this.publish({ status: 'error', hosts: this.snapshot.hosts });
      throw new Error('Failed to initialize Paseo connection pool');
    }
  }

  private attachRuntime(credential: StoredHostCredential): Runtime {
    const generation = (this.generations.get(credential.serverId) ?? 0) + 1;
    this.generations.set(credential.serverId, generation);
    const client = this.deps.createClient({
      credential,
      clientId: this.clientId!,
      appVersion: this.deps.appVersion,
      clientInfo: this.deps.clientInfo,
      runtimeGeneration: generation,
    });
    const placeholder = hostSnapshot(credential, generation, client.getConnectionState(), null, null, client);
    const runtime: Runtime = {
      credential,
      client,
      generation,
      unsubscribe: () => undefined,
      heartbeat: null,
      connectedAt: null,
      lastOnlineAt: null,
      snapshot: placeholder,
    };
    this.runtimes.set(credential.serverId, runtime);
    runtime.unsubscribe = client.subscribeConnectionStatus((state) => {
      if (this.runtimes.get(credential.serverId) !== runtime) return;
      this.acceptConnectionState(runtime, state);
    });
    void client.connect().catch(() => {
      if (this.runtimes.get(credential.serverId) === runtime) {
        this.acceptConnectionState(runtime, client.getConnectionState());
      }
    });
    return runtime;
  }

  private async upsertRuntime(credential: StoredHostCredential): Promise<void> {
    const previous = this.runtimes.get(credential.serverId);
    if (previous && sameClientConfiguration(previous.credential, credential)) {
      previous.credential = credential;
      previous.snapshot = hostSnapshot(
        credential,
        previous.generation,
        previous.client.getConnectionState(),
        previous.connectedAt,
        previous.lastOnlineAt,
        previous.client,
      );
      this.publishReadyHosts();
      return;
    }

    if (previous) {
      this.runtimes.delete(credential.serverId);
      previous.unsubscribe();
      this.stopHeartbeat(previous);
      await previous.client.close().catch(() => undefined);
    } else {
      this.order.push(credential.serverId);
    }
    this.attachRuntime(credential);
    this.publishReadyHosts();
  }

  private acceptConnectionState(runtime: Runtime, state: ClientConnectionState): void {
    if (state.status === 'connected') {
      const now = new Date(this.clock.now()).toISOString();
      runtime.connectedAt = now;
      runtime.lastOnlineAt = now;
      this.startHeartbeat(runtime);
      this.refreshAutoDisplayName(runtime);
    } else {
      this.stopHeartbeat(runtime);
    }
    runtime.snapshot = hostSnapshot(
      runtime.credential,
      runtime.generation,
      state,
      runtime.connectedAt,
      runtime.lastOnlineAt,
      runtime.client,
    );
    if (this.snapshot.status === 'ready') this.publishReadyHosts();
  }

  /**
   * Refresh automatic names from server_info, the only source of the hostname.
   * Preserve custom and legacy names. Serialize writes with renames and removals.
   */
  private refreshAutoDisplayName(runtime: Runtime): void {
    const serverId = runtime.credential.serverId;
    if (hostNameSource(runtime.credential) !== 'auto') return;
    const serverInfo = runtime.client.getLastServerInfoMessage();
    if (!serverInfo || serverInfo.serverId !== serverId) return;
    const name = normalizeDisplayName(serverInfo.hostname, serverId);
    if (name === runtime.credential.displayName) return;
    void this.enqueue(async () => {
      // Do not revive a removed or replaced host.
      if (this.runtimes.get(serverId) !== runtime) return;
      const updated = await this.deps.vault.updateAutoDisplayName(serverId, name).catch(() => null);
      if (!updated || this.runtimes.get(serverId) !== runtime) return;
      runtime.credential = updated;
      runtime.snapshot = { ...runtime.snapshot, displayName: updated.displayName };
      this.publishReadyHosts();
    });
  }

  private startHeartbeat(runtime: Runtime): void {
    this.stopHeartbeat(runtime);
    this.sendHeartbeat(runtime);
    runtime.heartbeat = this.clock.setInterval(
      () => this.sendHeartbeat(runtime),
      HEARTBEAT_INTERVAL_MS,
    );
  }

  private stopHeartbeat(runtime: Runtime): void {
    if (runtime.heartbeat === null) return;
    this.clock.clearInterval(runtime.heartbeat);
    runtime.heartbeat = null;
  }

  private sendHeartbeat(runtime: Runtime): void {
    if (!runtime.client.isConnected) return;
    try {
      runtime.client.sendHeartbeat({
        deviceType: 'mobile',
        focusedAgentId:
          this.focusedServerId === runtime.credential.serverId ? this.focusedAgentId : null,
        focusedTerminalId: null,
        lastActivityAt: new Date(this.lastActivityAtMs).toISOString(),
        appVisible: this.appVisible,
        appVisibilityChangedAt: new Date(this.appVisibilityChangedAtMs).toISOString(),
      });
    } catch {
      // WebSocket subscriptions report failures. Heartbeats must never disrupt the UI lifecycle.
    }
  }

  private sendAllHeartbeats(): void {
    for (const runtime of this.runtimes.values()) this.sendHeartbeat(runtime);
  }

  private ensureConnectedAll(verify: boolean): void {
    for (const runtime of this.runtimes.values()) {
      runtime.client.ensureConnected({ verify });
    }
  }

  private connectProbe(client: ConnectionPoolClient, signal?: AbortSignal): Promise<void> {
    if (signal?.aborted) return Promise.reject(abortError());
    return new Promise((resolve, reject) => {
      let settled = false;
      let timer: TimeoutHandle | null = null;
      const onAbort = () => {
        void client.close().catch(() => undefined);
        finish(() => reject(abortError()));
      };
      const cleanup = () => {
        if (timer !== null) this.clock.clearTimeout(timer);
        signal?.removeEventListener('abort', onAbort);
      };
      const finish = (callback: () => void) => {
        if (settled) return;
        settled = true;
        cleanup();
        callback();
      };
      signal?.addEventListener('abort', onAbort, { once: true });
      timer = this.clock.setTimeout(
        () => finish(() => reject(new PairingConnectionError('timeout'))),
        PAIRING_TIMEOUT_MS,
      );
      if (signal?.aborted) {
        onAbort();
        return;
      }
      void client.connect().then(
        () => finish(resolve),
        (error: unknown) => finish(() => reject(error)),
      );
    });
  }

  private requireClientId(): Promise<string> {
    if (this.clientId) return Promise.resolve(this.clientId);
    return this.deps.identity.getOrCreate().then((clientId) => {
      this.clientId = clientId;
      return clientId;
    });
  }

  private publishReadyHosts(): void {
    this.publish({
      status: 'ready',
      hosts: this.order.flatMap((serverId) => {
        const runtime = this.runtimes.get(serverId);
        return runtime ? [runtime.snapshot] : [];
      }),
    });
  }

  private publish(snapshot: ConnectionPoolSnapshot): void {
    this.snapshot = snapshot;
    for (const listener of this.listeners) {
      try {
        listener();
      } catch {
        // Isolate observers so one subscriber cannot block the others.
      }
    }
  }

  private enqueue<T>(operation: () => Promise<T>): Promise<T> {
    const next = this.mutation.then(operation, operation);
    this.mutation = next.then(
      () => undefined,
      () => undefined,
    );
    return next;
  }
}

function abortError(): Error {
  const error = new Error('Pairing was cancelled');
  error.name = 'AbortError';
  return error;
}

function isAbortError(error: unknown): boolean {
  return error instanceof Error && error.name === 'AbortError';
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) throw abortError();
}

function hostSnapshot(
  credential: StoredHostCredential,
  generation: number,
  state: ClientConnectionState,
  connectedAt: string | null,
  lastOnlineAt: string | null,
  client: ConnectionPoolClient,
): HostConnectionSnapshot {
  const rejection = client.helloRejection;
  const errorCode = connectionErrorCode(rejection?.reason, state.status);
  return {
    serverId: credential.serverId,
    displayName: credential.displayName,
    relay: credential.relay.endpoint,
    phase: connectionPhase(state, rejection?.reason, lastOnlineAt),
    errorCode,
    nextRetryAt: state.status === 'disconnected' ? (state.nextRetryAt ?? null) : null,
    connectedAt,
    lastOnlineAt,
    livenessRttMs: state.status === 'connected' ? client.getLastLivenessRttMs() : null,
    generation,
  };
}

function connectionPhase(
  state: ClientConnectionState,
  rejectionReason: string | undefined,
  lastOnlineAt: string | null,
): HostConnectionPhase {
  if (rejectionReason === 'password_required' || rejectionReason === 'incorrect_password') {
    return 'auth_required';
  }
  if (rejectionReason) return 'refused';
  switch (state.status) {
    case 'idle':
      return 'idle';
    case 'connecting':
      return lastOnlineAt ? 'reconnecting' : 'connecting';
    case 'connected':
      return 'online';
    case 'disconnected':
      return state.nextRetryAt ? 'reconnecting' : 'offline';
    case 'disposed':
      return 'offline';
  }
}

function connectionErrorCode(
  rejectionReason: string | undefined,
  status: ClientConnectionState['status'],
): HostConnectionErrorCode {
  if (rejectionReason === 'password_required') return 'password_required';
  if (rejectionReason === 'incorrect_password') return 'incorrect_password';
  if (rejectionReason === 'incompatible_protocol') return 'incompatible_protocol';
  if (rejectionReason) return 'connection_refused';
  return status === 'disconnected' || status === 'disposed' ? 'offline' : null;
}

function mapProbeError(client: ConnectionPoolClient, _error: unknown): PairingConnectionError {
  const reason = client.helloRejection?.reason;
  if (reason === 'password_required') return new PairingConnectionError('password_required');
  if (reason === 'incorrect_password') return new PairingConnectionError('incorrect_password');
  if (reason === 'incompatible_protocol') return new PairingConnectionError('incompatible_protocol');
  if (reason) return new PairingConnectionError('connection_refused');
  return new PairingConnectionError('secure_connection_failed');
}

function connectionChanged(current: StoredHostCredential, next: ValidatedPairingOffer): boolean {
  return (
    current.daemonPublicKeyB64 !== next.daemonPublicKeyB64 ||
    current.relay.endpoint !== next.relay.endpoint ||
    current.relay.useTls !== next.relay.useTls
  );
}

function sameClientConfiguration(
  current: StoredHostCredential,
  next: StoredHostCredential,
): boolean {
  return !connectionChanged(current, {
    v: 2,
    serverId: next.serverId,
    daemonPublicKeyB64: next.daemonPublicKeyB64,
    relay: next.relay,
    minimumSecurityMode: 'protected',
  }) && current.password === next.password;
}

function normalizeDisplayName(value: string | null | undefined, serverId: string): string {
  const cleaned = (value ?? '')
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .trim()
    .slice(0, 100);
  if (cleaned) return cleaned;
  const fallback = serverId.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 100);
  return fallback;
}
