import { Buffer } from 'buffer';
import { describe, expect, it, vi } from 'vitest';

import {
  ClientIdentityStore,
  CredentialVault,
  CredentialVaultError,
  hostNameSource,
  type HostCredentialInput,
  type SecureKeyValueStore,
} from './credentials';

class MemorySecureStore implements SecureKeyValueStore {
  readonly values = new Map<string, string>();
  setCalls = 0;
  failSetAt: number | null = null;

  async getItem(key: string) {
    return this.values.get(key) ?? null;
  }

  async setItem(key: string, value: string) {
    this.setCalls += 1;
    if (this.setCalls === this.failSetAt) throw new Error('native secret must not escape');
    this.values.set(key, value);
  }

  async deleteItem(key: string) {
    this.values.delete(key);
  }
}

const KEY = Buffer.alloc(32, 9).toString('base64');
const TEST_PASSWORD = ['test', 'password'].join('-');
const CORRUPTED_SECRET = ['not', 'a', 'real', 'secret'].join('-');
const input = (name = '工作站'): HostCredentialInput => ({
  displayName: name,
  offer: {
    v: 2,
    serverId: 'srv_1',
    daemonPublicKeyB64: KEY,
    relay: { endpoint: 'relay.paseo.sh:443', useTls: true },
    minimumSecurityMode: 'protected',
  },
  password: TEST_PASSWORD,
});

function ids(...values: string[]) {
  let index = 0;
  return () => values[index++] ?? 'fallback-record-id';
}

describe('CredentialVault', () => {
  it('stores sensitive host material, updates in place, and preserves creation time', async () => {
    const storage = new MemorySecureStore();
    const dates = [new Date('2026-01-01T00:00:00.000Z'), new Date('2026-01-02T00:00:00.000Z')];
    let date = 0;
    const vault = new CredentialVault(storage, ids('record-id-0001'), () => dates[date++] ?? dates[1]);

    const first = await vault.saveHost(input());
    const updated = await vault.saveHost(input('主力电脑'));

    expect(updated.recordId).toBe(first.recordId);
    expect(updated.createdAt).toBe(first.createdAt);
    expect(updated.displayName).toBe('主力电脑');
    expect(await vault.listHosts()).toEqual([updated]);
    expect(JSON.stringify([...storage.values.values()])).toContain(TEST_PASSWORD);
  });

  it('stores pairing names as automatic so the hostname may refresh them later', async () => {
    const storage = new MemorySecureStore();
    const vault = new CredentialVault(storage, ids('record-id-0001'));
    const saved = await vault.saveHost(input());

    expect(saved.nameSource).toBe('auto');
    await expect(vault.updateAutoDisplayName('srv_1', '家里的电脑')).resolves.toMatchObject({
      displayName: '家里的电脑',
      nameSource: 'auto',
    });
    await expect(vault.updateAutoDisplayName('srv_missing', '幽灵电脑')).resolves.toBeNull();
  });

  it('marks a manual rename as user-owned and never refreshes it automatically', async () => {
    const storage = new MemorySecureStore();
    const vault = new CredentialVault(storage, ids('record-id-0001'));
    await vault.saveHost(input());

    const renamed = await vault.renameHost('srv_1', '主力电脑');
    expect(renamed?.nameSource).toBe('user');
    await expect(vault.updateAutoDisplayName('srv_1', '电脑真名')).resolves.toMatchObject({
      displayName: '主力电脑',
      nameSource: 'user',
    });
    await expect(vault.getHost('srv_1')).resolves.toMatchObject({ displayName: '主力电脑' });
  });

  it('keeps a user rename when the same host is paired again', async () => {
    const storage = new MemorySecureStore();
    const vault = new CredentialVault(storage, ids('record-id-0001'));
    await vault.saveHost(input());
    await vault.renameHost('srv_1', '主力电脑');

    const pairedAgain = await vault.saveHost({ ...input('新名字'), nameSource: 'auto' });
    expect(pairedAgain).toMatchObject({ displayName: '主力电脑', nameSource: 'user' });
  });

  it('treats records without nameSource as user-named and rejects unknown sources', async () => {
    const storage = new MemorySecureStore();
    const vault = new CredentialVault(storage, ids('record-id-0001'));
    await vault.saveHost(input());
    const recordKey = [...storage.values.keys()].find((key) => key.includes('host.v1.'))!;
    const record = JSON.parse(storage.values.get(recordKey)!) as Record<string, unknown>;
    delete record.nameSource;
    storage.values.set(recordKey, JSON.stringify(record));

    const [legacy] = await vault.listHosts();
    expect(legacy?.displayName).toBe('工作站');
    expect(legacy ? hostNameSource(legacy) : null).toBe('user');
    await expect(vault.updateAutoDisplayName('srv_1', '自动名字')).resolves.toMatchObject({
      displayName: '工作站',
    });

    storage.values.set(recordKey, JSON.stringify({ ...record, nameSource: 'robot' }));
    await expect(vault.getHost('srv_1')).rejects.toMatchObject({ code: 'corrupt' });
  });

  it('serializes concurrent host writes so no manifest entry is lost', async () => {
    const storage = new MemorySecureStore();
    const vault = new CredentialVault(storage, ids('record-id-0001', 'record-id-0002'));
    const first = input('第一台');
    first.offer = { ...first.offer, serverId: 'srv_1' };
    const second = input('第二台');
    second.offer = { ...second.offer, serverId: 'srv_2' };

    await Promise.all([vault.saveHost(first), vault.saveHost(second)]);

    expect((await vault.listHosts()).map((host) => host.serverId)).toEqual(['srv_1', 'srv_2']);
  });

  it('renames a host in secure storage without changing its identity', async () => {
    const storage = new MemorySecureStore();
    const vault = new CredentialVault(storage, ids('record-id-0001'));
    const saved = await vault.saveHost(input());

    const renamed = await vault.renameHost('srv_1', '主力电脑');

    expect(renamed).toMatchObject({
      recordId: saved.recordId,
      serverId: saved.serverId,
      displayName: '主力电脑',
    });
    expect((await vault.getHost('srv_1'))?.displayName).toBe('主力电脑');
  });

  it('requires explicit confirmation before replacing a daemon key or relay route', async () => {
    const storage = new MemorySecureStore();
    const vault = new CredentialVault(storage, ids('record-id-0001'));
    const first = await vault.saveHost(input());
    const changed = input('主力电脑');
    changed.offer = {
      ...changed.offer,
      daemonPublicKeyB64: Buffer.alloc(32, 10).toString('base64'),
      relay: { endpoint: 'relay.example.test:443', useTls: true },
    };

    await expect(vault.saveHost(changed)).rejects.toMatchObject({
      code: 'confirmation_required',
    });
    expect(await vault.getHost('srv_1')).toEqual(first);
    await expect(
      vault.saveHost(changed, { allowConnectionChange: true }),
    ).resolves.toMatchObject({
      daemonPublicKeyB64: changed.offer.daemonPublicKeyB64,
      relay: changed.offer.relay,
    });
  });

  it('rolls back a newly written secret when the manifest write fails', async () => {
    const storage = new MemorySecureStore();
    storage.failSetAt = 2;
    const vault = new CredentialVault(storage, ids('record-id-0001'));

    await expect(vault.saveHost(input())).rejects.toMatchObject({
      name: 'CredentialVaultError',
      code: 'storage_unavailable',
    });
    expect(storage.values.size).toBe(0);
  });

  it('deletes the secret before its index and repairs a stale index after interruption', async () => {
    const storage = new MemorySecureStore();
    const vault = new CredentialVault(storage, ids('record-id-0001'));
    await vault.saveHost(input());
    storage.failSetAt = storage.setCalls + 1;

    await expect(vault.deleteHost('srv_1')).rejects.toBeInstanceOf(CredentialVaultError);
    storage.failSetAt = null;
    await expect(vault.listHosts()).resolves.toEqual([]);
    await expect(vault.getHost('srv_1')).resolves.toBeNull();
  });

  it('rejects forged runtime input before writing any secret', async () => {
    const storage = new MemorySecureStore();
    const vault = new CredentialVault(storage, ids('record-id-0001'));
    const forged = input();
    forged.offer = { ...forged.offer, daemonPublicKeyB64: 'not-a-key' };

    await expect(vault.saveHost(forged)).rejects.toMatchObject({ code: 'invalid' });
    expect(storage.values.size).toBe(0);
  });

  it('fails closed on corrupted stored records without exposing their contents', async () => {
    const storage = new MemorySecureStore();
    const vault = new CredentialVault(storage, ids('record-id-0001'));
    await vault.saveHost(input());
    const recordKey = [...storage.values.keys()].find((key) => key.includes('host.v1.'))!;
    storage.values.set(recordKey, JSON.stringify({ password: CORRUPTED_SECRET }));

    await expect(vault.listHosts()).rejects.toMatchObject({
      code: 'corrupt',
      // Errors carry stable codes for translation by the UI.
      message: 'corrupt',
    });
  });

  it('rejects structurally valid records with corrupted security material', async () => {
    const storage = new MemorySecureStore();
    const vault = new CredentialVault(storage, ids('record-id-0001'));
    await vault.saveHost(input());
    const recordKey = [...storage.values.keys()].find((key) => key.includes('host.v1.'))!;
    const record = JSON.parse(storage.values.get(recordKey)!) as Record<string, unknown>;
    storage.values.set(recordKey, JSON.stringify({ ...record, daemonPublicKeyB64: 'not-a-key' }));

    await expect(vault.getHost('srv_1')).rejects.toMatchObject({ code: 'corrupt' });
  });

  it('enforces a bounded host registry', async () => {
    const storage = new MemorySecureStore();
    let sequence = 0;
    const vault = new CredentialVault(storage, () => `record-id-${String(sequence++).padStart(4, '0')}`);
    for (let i = 0; i < 64; i += 1) {
      const next = input(`电脑 ${i}`);
      next.offer = { ...next.offer, serverId: `srv_${i}` };
      await vault.saveHost(next);
    }
    const overflow = input('太多电脑');
    overflow.offer = { ...overflow.offer, serverId: 'srv_overflow' };
    await expect(vault.saveHost(overflow)).rejects.toMatchObject({ code: 'limit' });
  });
});

describe('ClientIdentityStore', () => {
  it('deduplicates concurrent reads and persists one CSPRNG-derived client ID', async () => {
    const storage = new MemorySecureStore();
    const random = vi.fn(() => 'client-id-00000001');
    const identities = new ClientIdentityStore(storage, random);

    const [a, b] = await Promise.all([identities.getOrCreate(), identities.getOrCreate()]);
    expect(a).toBe('cid_clientid00000001');
    expect(b).toBe(a);
    expect(random).toHaveBeenCalledOnce();
    expect(storage.setCalls).toBe(1);
  });
});
