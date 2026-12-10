import { Buffer } from 'buffer';
import { describe, expect, it } from 'vitest';

import { PairingLinkError, parsePairingLink } from './pairing';

const KEY = Buffer.alloc(32, 7).toString('base64');

function link(payload: unknown, scheme = 'https://app.paseo.sh/') {
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  return `${scheme}#offer=${encoded}`;
}

function offer(overrides: Record<string, unknown> = {}) {
  return {
    v: 2,
    serverId: 'srv_test-1',
    daemonPublicKeyB64: KEY,
    relay: { endpoint: 'relay.paseo.sh:443' },
    ...overrides,
  };
}

describe('parsePairingLink', () => {
  it('normalizes a valid v2 offer and enforces protected Noise mode', () => {
    expect(parsePairingLink(link(offer()))).toEqual({
      v: 2,
      serverId: 'srv_test-1',
      daemonPublicKeyB64: KEY,
      relay: { endpoint: 'relay.paseo.sh:443', useTls: true },
      minimumSecurityMode: 'protected',
    });
  });

  it('accepts the paseo carrier scheme and preserves explicit relay TLS', () => {
    const parsed = parsePairingLink(
      link(offer({ relay: { endpoint: '10.0.0.8:8443', useTls: false } }), 'paseo://pair'),
    );
    expect(parsed.relay).toEqual({ endpoint: '10.0.0.8:8443', useTls: false });
  });

  it.each([
    ['', 'empty'],
    ['javascript:alert(1)#offer=abc', 'unsupported_scheme'],
    ['https://app.paseo.sh/', 'missing_offer'],
    ['https://app.paseo.sh/#offer=***', 'malformed_offer'],
    [link(offer({ daemonPublicKeyB64: Buffer.alloc(31).toString('base64') })), 'invalid_daemon_key'],
    [link(offer({ serverId: 'bad\nserver' })), 'invalid_server_id'],
    [link(offer({ relay: { endpoint: 'relay.paseo.sh:443/path' } })), 'invalid_relay'],
    [link(offer({ relay: { endpoint: 'evil:host:443' } })), 'invalid_relay'],
  ])('rejects unsafe input without echoing it (%s)', (input, code) => {
    try {
      parsePairingLink(input);
      throw new Error('expected parser to reject');
    } catch (error) {
      expect(error).toBeInstanceOf(PairingLinkError);
      expect((error as PairingLinkError).code).toBe(code);
      expect((error as Error).message).not.toContain(KEY);
      if (input) expect((error as Error).message).not.toContain(input);
    }
  });

  it('bounds QR payload size before decoding', () => {
    expect(() => parsePairingLink(`https://app.paseo.sh/#offer=${'a'.repeat(17 * 1024)}`)).toThrowError(
      expect.objectContaining({ code: 'too_large' }),
    );
  });
});
