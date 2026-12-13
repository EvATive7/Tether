import {
  validatePairingOffer,
  type ValidatedPairingOffer,
} from './pairing';

const MANIFEST_KEY = 'tether.paseo.manifest.v1';
const CLIENT_ID_KEY = 'tether.paseo.client-id.v1';
const RECORD_PREFIX = 'tether.paseo.host.v1.';
const MAX_HOSTS = 64;
const MAX_RECORD_BYTES = 16 * 1024;
const SAFE_ID = /^[A-Za-z0-9_-]{8,128}$/;
const CONTROL = /[\u0000-\u001f\u007f]/;

export interface SecureKeyValueStore {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  deleteItem(key: string): Promise<void>;
}

/**
 * `auto` names come from the daemon hostname after the first connection and may be refreshed;
 * `user` names come from a manual rename and are never overwritten automatically.
 */
export type HostNameSource = 'auto' | 'user';

export type HostCredentialInput = {
  displayName: string;
  nameSource?: HostNameSource;
  offer: ValidatedPairingOffer;
  password?: string;
};

export type VaultOperationOptions = {
  signal?: AbortSignal;
};

export type StoredHostCredential = {
  version: 1;
  recordId: string;
  displayName: string;
  nameSource?: HostNameSource;
  serverId: string;
  daemonPublicKeyB64: string;
  relay: {
    endpoint: string;
    useTls: boolean;
  };
  minimumSecurityMode: 'protected';
  password?: string;
  createdAt: string;
  updatedAt: string;
};

/** Records written before `nameSource` existed belong to a user-chosen name. */
export function hostNameSource(credential: Pick<StoredHostCredential, 'nameSource'>): HostNameSource {
  return credential.nameSource === 'auto' ? 'auto' : 'user';
}

type Manifest = {
  version: 1;
  entries: { recordId: string; serverId: string }[];
};

export type CredentialVaultErrorCode =
  | 'corrupt'
  | 'limit'
  | 'invalid'
  | 'confirmation_required'
  | 'storage_unavailable';

export class CredentialVaultError extends Error {
  /** `message` is the stable code; the UI translates it (see `error.<code>` keys). */
  constructor(readonly code: CredentialVaultErrorCode) {
    super(code);
    this.name = 'CredentialVaultError';
  }
}

export class CredentialVault {
  private operation: Promise<void> = Promise.resolve();

  constructor(
    private readonly storage: SecureKeyValueStore,
    private readonly randomId: () => string,
    private readonly now: () => Date = () => new Date(),
  ) {}

  listHosts(): Promise<StoredHostCredential[]> {
    return this.exclusive(() => this.listHostsUnlocked());
  }

  private async listHostsUnlocked(): Promise<StoredHostCredential[]> {
    const manifest = await this.readManifest();
    const hosts: StoredHostCredential[] = [];
    const liveEntries: Manifest['entries'] = [];

    for (const entry of manifest.entries) {
      const raw = await this.read(recordKey(entry.recordId));
      if (raw === null) continue; // Repair dangling entries after interrupted index updates.
      const host = parseRecord(raw);
      if (host.recordId !== entry.recordId || host.serverId !== entry.serverId) {
        throw new CredentialVaultError('corrupt');
      }
      hosts.push(host);
      liveEntries.push(entry);
    }

    if (liveEntries.length !== manifest.entries.length) {
      await this.writeManifest({ version: 1, entries: liveEntries });
    }
    return hosts;
  }

  getHost(serverId: string): Promise<StoredHostCredential | null> {
    return this.exclusive(() => this.getHostUnlocked(serverId));
  }

  private async getHostUnlocked(serverId: string): Promise<StoredHostCredential | null> {
    const id = validateServerId(serverId);
    const manifest = await this.readManifest();
    const entry = manifest.entries.find((item) => item.serverId === id);
    if (!entry) return null;
    const raw = await this.read(recordKey(entry.recordId));
    if (raw === null) {
      await this.writeManifest({
        version: 1,
        entries: manifest.entries.filter((item) => item.recordId !== entry.recordId),
      });
      return null;
    }
    const host = parseRecord(raw);
    if (host.recordId !== entry.recordId || host.serverId !== entry.serverId) {
      throw new CredentialVaultError('corrupt');
    }
    return host;
  }

  saveHost(
    input: HostCredentialInput,
    options: { allowConnectionChange?: boolean; signal?: AbortSignal } = {},
  ): Promise<StoredHostCredential> {
    return this.exclusive(() => this.saveHostUnlocked(input, options));
  }

  private async saveHostUnlocked(
    input: HostCredentialInput,
    options: { allowConnectionChange?: boolean; signal?: AbortSignal },
  ): Promise<StoredHostCredential> {
    const valid = validateInput(input);
    const manifest = await this.readManifest();
    const existingEntry = manifest.entries.find((entry) => entry.serverId === valid.offer.serverId);
    if (!existingEntry && manifest.entries.length >= MAX_HOSTS) throw new CredentialVaultError('limit');

    const recordId = existingEntry?.recordId ?? validateRandomId(this.randomId());
    const previous = existingEntry ? await this.read(recordKey(recordId)) : null;
    const previousHost = previous ? parseRecord(previous) : null;
    if (
      previousHost &&
      connectionChanged(previousHost, valid.offer) &&
      !options.allowConnectionChange
    ) {
      throw new CredentialVaultError('confirmation_required');
    }
    const createdAt = previousHost?.createdAt ?? this.now().toISOString();
    // Use a placeholder for nameless links and preserve user overrides.
    const userName = previousHost !== null && hostNameSource(previousHost) === 'user'
      ? previousHost.displayName
      : null;
    const host: StoredHostCredential = {
      version: 1,
      recordId,
      displayName: userName ?? valid.displayName,
      nameSource: userName === null ? (valid.nameSource ?? 'auto') : 'user',
      serverId: valid.offer.serverId,
      daemonPublicKeyB64: valid.offer.daemonPublicKeyB64,
      relay: { ...valid.offer.relay },
      minimumSecurityMode: 'protected',
      ...(valid.password ? { password: valid.password } : {}),
      createdAt,
      updatedAt: this.now().toISOString(),
    };
    const serialized = JSON.stringify(host);
    if (serialized.length > MAX_RECORD_BYTES) throw new CredentialVaultError('invalid');

    throwIfAborted(options.signal);
    await this.write(recordKey(recordId), serialized);
    try {
      throwIfAborted(options.signal);
      if (!existingEntry) {
        await this.writeManifest({
          version: 1,
          entries: [...manifest.entries, { recordId, serverId: host.serverId }],
        });
      }
      throwIfAborted(options.signal);
    } catch (error) {
      if (!existingEntry) {
        if (manifest.entries.length > 0) await this.writeManifest(manifest).catch(() => undefined);
        else await this.delete(MANIFEST_KEY).catch(() => undefined);
        await this.delete(recordKey(recordId)).catch(() => undefined);
      } else if (previous !== null) {
        await this.write(recordKey(recordId), previous).catch(() => undefined);
      }
      throw error;
    }
    return host;
  }

  deleteHost(serverId: string): Promise<boolean> {
    return this.exclusive(() => this.deleteHostUnlocked(serverId));
  }

  private async deleteHostUnlocked(serverId: string): Promise<boolean> {
    const id = validateServerId(serverId);
    const manifest = await this.readManifest();
    const entry = manifest.entries.find((item) => item.serverId === id);
    if (!entry) return false;

    // Delete secrets first. The next read repairs dangling entries after interruption.
    await this.delete(recordKey(entry.recordId));
    await this.writeManifest({
      version: 1,
      entries: manifest.entries.filter((item) => item.recordId !== entry.recordId),
    });
    return true;
  }

  renameHost(serverId: string, name: string): Promise<StoredHostCredential | null> {
    return this.exclusive(async () => {
      const id = validateServerId(serverId);
      const displayName = validateDisplayName(name);
      const manifest = await this.readManifest();
      const entry = manifest.entries.find((item) => item.serverId === id);
      if (!entry) return null;
      const key = recordKey(entry.recordId);
      const raw = await this.read(key);
      if (raw === null) {
        await this.writeManifest({
          version: 1,
          entries: manifest.entries.filter((item) => item.recordId !== entry.recordId),
        });
        return null;
      }
      const previous = parseRecord(raw);
      if (previous.serverId !== id || previous.recordId !== entry.recordId) {
        throw new CredentialVaultError('corrupt');
      }
      const renamed: StoredHostCredential = {
        ...previous,
        displayName,
        nameSource: 'user',
        updatedAt: this.now().toISOString(),
      };
      await this.write(key, JSON.stringify(renamed));
      return renamed;
    });
  }

  /**
   * Refreshes a name derived from the daemon hostname. Hosts renamed by the user (including records
   * written before `nameSource` existed) are left alone, and a deleted host is never resurrected.
   */
  updateAutoDisplayName(serverId: string, name: string): Promise<StoredHostCredential | null> {
    return this.exclusive(async () => {
      const id = validateServerId(serverId);
      const displayName = validateDisplayName(name);
      const manifest = await this.readManifest();
      const entry = manifest.entries.find((item) => item.serverId === id);
      if (!entry) return null;
      const key = recordKey(entry.recordId);
      const raw = await this.read(key);
      if (raw === null) {
        await this.writeManifest({
          version: 1,
          entries: manifest.entries.filter((item) => item.recordId !== entry.recordId),
        });
        return null;
      }
      const previous = parseRecord(raw);
      if (previous.serverId !== id || previous.recordId !== entry.recordId) {
        throw new CredentialVaultError('corrupt');
      }
      if (hostNameSource(previous) !== 'auto' || previous.displayName === displayName) return previous;
      const updated: StoredHostCredential = {
        ...previous,
        displayName,
        nameSource: 'auto',
        updatedAt: this.now().toISOString(),
      };
      await this.write(key, JSON.stringify(updated));
      return updated;
    });
  }

  clearHosts(): Promise<void> {
    return this.exclusive(() => this.clearHostsUnlocked());
  }

  private async clearHostsUnlocked(): Promise<void> {
    const manifest = await this.readManifest();
    for (const entry of manifest.entries) await this.delete(recordKey(entry.recordId));
    await this.delete(MANIFEST_KEY);
  }

  private exclusive<T>(operation: () => Promise<T>): Promise<T> {
    const next = this.operation.then(operation, operation);
    this.operation = next.then(() => undefined, () => undefined);
    return next;
  }

  private async readManifest(): Promise<Manifest> {
    const raw = await this.read(MANIFEST_KEY);
    return raw === null ? { version: 1, entries: [] } : parseManifest(raw);
  }

  private writeManifest(manifest: Manifest): Promise<void> {
    return this.write(MANIFEST_KEY, JSON.stringify(manifest));
  }

  private async read(key: string): Promise<string | null> {
    try {
      return await this.storage.getItem(key);
    } catch {
      throw new CredentialVaultError('storage_unavailable');
    }
  }

  private async write(key: string, value: string): Promise<void> {
    try {
      await this.storage.setItem(key, value);
    } catch {
      throw new CredentialVaultError('storage_unavailable');
    }
  }

  private async delete(key: string): Promise<void> {
    try {
      await this.storage.deleteItem(key);
    } catch {
      throw new CredentialVaultError('storage_unavailable');
    }
  }
}

export class ClientIdentityStore {
  private cached: string | null = null;
  private inFlight: Promise<string> | null = null;

  constructor(
    private readonly storage: SecureKeyValueStore,
    private readonly randomId: () => string,
  ) {}

  getOrCreate(): Promise<string> {
    if (this.cached) return Promise.resolve(this.cached);
    if (this.inFlight) return this.inFlight;
    this.inFlight = this.resolve();
    return this.inFlight.finally(() => {
      this.inFlight = null;
    });
  }

  private async resolve(): Promise<string> {
    try {
      const existing = await this.storage.getItem(CLIENT_ID_KEY);
      if (existing && /^cid_[A-Za-z0-9_-]{8,128}$/.test(existing)) {
        this.cached = existing;
        return existing;
      }
      if (existing !== null) await this.storage.deleteItem(CLIENT_ID_KEY);
      const next = `cid_${validateRandomId(this.randomId())}`;
      await this.storage.setItem(CLIENT_ID_KEY, next);
      this.cached = next;
      return next;
    } catch {
      throw new CredentialVaultError('storage_unavailable');
    }
  }
}

function validateDisplayName(name: string): string {
  const displayName = name.trim();
  if (!displayName || displayName.length > 100 || CONTROL.test(displayName)) {
    throw new CredentialVaultError('invalid');
  }
  return displayName;
}

function throwIfAborted(signal?: AbortSignal): void {
  if (!signal?.aborted) return;
  const error = new Error('Pairing was cancelled');
  error.name = 'AbortError';
  throw error;
}

function connectionChanged(
  current: StoredHostCredential,
  next: HostCredentialInput['offer'],
): boolean {
  return (
    current.daemonPublicKeyB64 !== next.daemonPublicKeyB64 ||
    current.relay.endpoint !== next.relay.endpoint ||
    current.relay.useTls !== next.relay.useTls
  );
}

function validateInput(input: HostCredentialInput): HostCredentialInput {
  const displayName = input.displayName.trim();
  if (!displayName || displayName.length > 100 || CONTROL.test(displayName)) {
    throw new CredentialVaultError('invalid');
  }
  let offer: ValidatedPairingOffer;
  try {
    offer = validatePairingOffer(input.offer);
  } catch {
    throw new CredentialVaultError('invalid');
  }
  if (input.offer.minimumSecurityMode !== 'protected') throw new CredentialVaultError('invalid');
  if (input.password !== undefined && (input.password.length === 0 || input.password.length > 4096)) {
    throw new CredentialVaultError('invalid');
  }
  return { ...input, displayName, offer };
}

function validateServerId(serverId: string): string {
  if (!serverId || serverId !== serverId.trim() || serverId.length > 256 || CONTROL.test(serverId)) {
    throw new CredentialVaultError('invalid');
  }
  return serverId;
}

function validateRandomId(id: string): string {
  const normalized = id.replace(/-/g, '');
  if (!SAFE_ID.test(normalized)) throw new CredentialVaultError('invalid');
  return normalized;
}

function recordKey(recordId: string): string {
  return `${RECORD_PREFIX}${recordId}`;
}

function parseJson(raw: string): unknown {
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    throw new CredentialVaultError('corrupt');
  }
}

function parseManifest(raw: string): Manifest {
  const value = parseJson(raw);
  if (!isRecord(value) || value.version !== 1 || !Array.isArray(value.entries) || value.entries.length > MAX_HOSTS) {
    throw new CredentialVaultError('corrupt');
  }
  const entries: Manifest['entries'] = [];
  const recordIds = new Set<string>();
  const serverIds = new Set<string>();
  for (const entry of value.entries) {
    if (!isRecord(entry) || typeof entry.recordId !== 'string' || typeof entry.serverId !== 'string') {
      throw new CredentialVaultError('corrupt');
    }
    const recordId = validateStoredId(entry.recordId);
    const serverId = validateStoredServerId(entry.serverId);
    if (recordIds.has(recordId) || serverIds.has(serverId)) throw new CredentialVaultError('corrupt');
    recordIds.add(recordId);
    serverIds.add(serverId);
    entries.push({ recordId, serverId });
  }
  return { version: 1, entries };
}

function parseRecord(raw: string): StoredHostCredential {
  const value = parseJson(raw);
  if (
    !isRecord(value) ||
    value.version !== 1 ||
    typeof value.recordId !== 'string' ||
    typeof value.displayName !== 'string' ||
    typeof value.serverId !== 'string' ||
    typeof value.daemonPublicKeyB64 !== 'string' ||
    !isRecord(value.relay) ||
    typeof value.relay.endpoint !== 'string' ||
    typeof value.relay.useTls !== 'boolean' ||
    value.minimumSecurityMode !== 'protected' ||
    (value.nameSource !== undefined && value.nameSource !== 'auto' && value.nameSource !== 'user') ||
    (value.password !== undefined && typeof value.password !== 'string') ||
    typeof value.createdAt !== 'string' ||
    typeof value.updatedAt !== 'string'
  ) {
    throw new CredentialVaultError('corrupt');
  }
  validateStoredId(value.recordId);
  validateStoredServerId(value.serverId);
  if (
    !value.displayName ||
    value.displayName !== value.displayName.trim() ||
    value.displayName.length > 100 ||
    CONTROL.test(value.displayName)
  ) {
    throw new CredentialVaultError('corrupt');
  }
  if (value.password !== undefined && (value.password.length === 0 || value.password.length > 4096)) {
    throw new CredentialVaultError('corrupt');
  }
  if (!isCanonicalIsoDate(value.createdAt) || !isCanonicalIsoDate(value.updatedAt)) {
    throw new CredentialVaultError('corrupt');
  }
  try {
    const normalized = validatePairingOffer({
      v: 2,
      serverId: value.serverId,
      daemonPublicKeyB64: value.daemonPublicKeyB64,
      relay: {
        endpoint: value.relay.endpoint,
        useTls: value.relay.useTls,
      },
    });
    if (
      normalized.daemonPublicKeyB64 !== value.daemonPublicKeyB64 ||
      normalized.relay.endpoint !== value.relay.endpoint
    ) {
      throw new Error('non-canonical record');
    }
  } catch {
    throw new CredentialVaultError('corrupt');
  }
  return value as unknown as StoredHostCredential;
}

function isCanonicalIsoDate(value: string): boolean {
  try {
    return new Date(value).toISOString() === value;
  } catch {
    return false;
  }
}

function validateStoredId(value: string): string {
  if (!SAFE_ID.test(value)) throw new CredentialVaultError('corrupt');
  return value;
}

function validateStoredServerId(value: string): string {
  if (!value || value !== value.trim() || value.length > 256 || CONTROL.test(value)) {
    throw new CredentialVaultError('corrupt');
  }
  return value;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
