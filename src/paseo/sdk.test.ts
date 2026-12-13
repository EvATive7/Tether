import { Buffer } from 'buffer';
import { describe, expect, it, vi } from 'vitest';

import { buildMobileClientConfig, createMobileDaemonClient, updateAgentName } from './sdk';

const TEST_DAEMON_KEY = Buffer.alloc(32, 11).toString('base64');

const credential = {
  version: 1 as const,
  recordId: 'recordid0001',
  displayName: '工作站',
  serverId: 'srv_contract',
  daemonPublicKeyB64: TEST_DAEMON_KEY,
  relay: { endpoint: 'relay.paseo.sh:443', useTls: true },
  minimumSecurityMode: 'protected' as const,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};

describe('Paseo SDK mobile adapter contract', () => {
  it('builds a protected mobile relay client without leaking credentials into the URL', () => {
    const password = ['test', 'password'].join('-');
    const config = buildMobileClientConfig({
      credential: { ...credential, password },
      clientId: 'cid_contract',
      appVersion: '1.0.0',
      runtimeGeneration: 2,
    });

    expect(config.clientType).toBe('mobile');
    expect(config.url).toBe(
      'wss://relay.paseo.sh/ws?serverId=srv_contract&role=client&v=2',
    );
    expect(config.url).not.toContain(password);
    expect(config.e2ee).toEqual({
      enabled: true,
      daemonPublicKeyB64: credential.daemonPublicKeyB64,
      minimumMode: 'protected',
    });
    expect(config.webSocketFactory?.supportsDrain).toBe(false);
  });

  it('keeps SDK provider snapshots expanded so compact daemon payloads reach the directory', () => {
    const config = buildMobileClientConfig({ credential, clientId: 'cid_contract' });
    expect(config.capabilities).toMatchObject({ plugin_timeline_items: false });
    // `providerSnapshots: 'wire'` would skip the SDK's compact expansion (entries stay empty, the real
    // data only in `compactSnapshot`); `providers.subscribe` updates share the same switch.
    expect(config.providerSnapshots).toBeUndefined();
  });

  it('declares the device identity in hello only when one is provided', () => {
    const clientInfo = {
      appKind: 'mobile',
      platform: 'android',
      name: 'Pixel 8',
      osName: 'Android',
      osVersion: '14',
      deviceModel: 'Google Pixel 8',
    } as const;

    const withIdentity = buildMobileClientConfig({ credential, clientId: 'cid_contract', clientInfo });
    expect(withIdentity.clientInfo).toEqual(clientInfo);

    const withoutIdentity = buildMobileClientConfig({ credential, clientId: 'cid_contract' });
    expect(withoutIdentity.clientInfo).toBeUndefined();
    expect('clientInfo' in withoutIdentity).toBe(false);
  });

  it('uses the SDK update_agent command for agent renames', async () => {
    const updateAgent = vi.fn(async () => undefined);
    await updateAgentName({ updateAgent } as never, 'agent-1', 'New title');
    expect(updateAgent).toHaveBeenCalledWith('agent-1', { name: 'New title' });
  });

  it('pins the internal API surface required by the mobile architecture', async () => {
    const client = createMobileDaemonClient({ credential, clientId: 'cid_contract' });
    expect(typeof client.connect).toBe('function');
    expect(typeof client.close).toBe('function');
    expect(typeof client.sendHeartbeat).toBe('function');
    expect(typeof client.cancelAgent).toBe('function');
    expect(typeof client.setAgentModel).toBe('function');
    expect(typeof client.setAgentMode).toBe('function');
    expect(typeof client.setAgentThinkingOption).toBe('function');
    expect(typeof client.uploadFile).toBe('function');
    expect(typeof client.subscribeAgentTimeline).toBe('function');
    await client.close();
  });
});
