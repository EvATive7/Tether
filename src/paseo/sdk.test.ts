import { Buffer } from 'buffer';
import { describe, expect, it } from 'vitest';

import { buildMobileClientConfig, createMobileDaemonClient } from './sdk';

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
