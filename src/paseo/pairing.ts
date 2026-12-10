import { Buffer } from 'buffer';
import {
  parseConnectionOfferFromUrl,
  type ConnectionOfferV2,
} from '@getpaseo/protocol/connection-offer';
import {
  normalizeHostPort,
  parseHostPort,
  shouldUseTlsForDefaultHostedRelay,
} from '@getpaseo/protocol/daemon-endpoints';

const MAX_LINK_LENGTH = 16 * 1024;
const MAX_SERVER_ID_LENGTH = 256;
const MAX_ENDPOINT_LENGTH = 512;
const CONTROL = /[\u0000-\u001f\u007f]/;
const HOSTNAME = /^[A-Za-z0-9.-]+$/;
const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;

export type PairingErrorCode =
  | 'empty'
  | 'too_large'
  | 'invalid_url'
  | 'unsupported_scheme'
  | 'missing_offer'
  | 'malformed_offer'
  | 'invalid_server_id'
  | 'invalid_daemon_key'
  | 'invalid_relay';

export class PairingLinkError extends Error {
  constructor(readonly code: PairingErrorCode) {
    super(messageForPairingError(code));
    this.name = 'PairingLinkError';
  }
}

export type ValidatedPairingOffer = {
  v: 2;
  serverId: string;
  daemonPublicKeyB64: string;
  relay: {
    endpoint: string;
    useTls: boolean;
  };
  /** Tether 只接受 Noise protected 模式，拒绝握手降级。 */
  minimumSecurityMode: 'protected';
};

export function messageForPairingError(code: PairingErrorCode): string {
  switch (code) {
    case 'empty':
      return '配对链接是空的';
    case 'too_large':
      return '配对链接过长';
    case 'unsupported_scheme':
      return '不支持这种配对链接';
    case 'missing_offer':
      return '链接中没有配对信息';
    case 'invalid_server_id':
      return '配对信息中的电脑标识无效';
    case 'invalid_daemon_key':
      return '配对信息中的安全密钥无效';
    case 'invalid_relay':
      return '配对信息中的中继地址无效';
    case 'invalid_url':
    case 'malformed_offer':
      return '配对链接无效';
  }
}

/**
 * 严格解析二维码或粘贴链接。错误不回显原链接，避免把 key pin 或密码带进日志/UI。
 */
export function parsePairingLink(input: string): ValidatedPairingOffer {
  const value = input.trim();
  if (!value) throw new PairingLinkError('empty');
  if (value.length > MAX_LINK_LENGTH) throw new PairingLinkError('too_large');
  if (CONTROL.test(value)) throw new PairingLinkError('invalid_url');

  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new PairingLinkError('invalid_url');
  }
  if (url.protocol !== 'https:' && url.protocol !== 'paseo:') {
    throw new PairingLinkError('unsupported_scheme');
  }
  if (!url.hash.startsWith('#offer=')) throw new PairingLinkError('missing_offer');
  const encoded = url.hash.slice('#offer='.length);
  if (!encoded || !/^[A-Za-z0-9_-]+$/.test(encoded)) {
    throw new PairingLinkError('malformed_offer');
  }

  let offer: ConnectionOfferV2 | null;
  try {
    offer = parseConnectionOfferFromUrl(value);
  } catch {
    throw new PairingLinkError('malformed_offer');
  }
  if (!offer) throw new PairingLinkError('missing_offer');

  return validatePairingOffer(offer);
}

export function validatePairingOffer(offer: ConnectionOfferV2): ValidatedPairingOffer {
  const serverId = validateServerId(offer.serverId);
  const daemonPublicKeyB64 = validateDaemonKey(offer.daemonPublicKeyB64);
  const relay = validateRelay(offer);
  return {
    v: 2,
    serverId,
    daemonPublicKeyB64,
    relay,
    minimumSecurityMode: 'protected',
  };
}

function validateServerId(value: string): string {
  if (
    value !== value.trim() ||
    value.length === 0 ||
    value.length > MAX_SERVER_ID_LENGTH ||
    CONTROL.test(value)
  ) {
    throw new PairingLinkError('invalid_server_id');
  }
  return value;
}

function validateDaemonKey(value: string): string {
  const key = value.trim();
  if (key !== value || !BASE64.test(key)) throw new PairingLinkError('invalid_daemon_key');
  let decoded: Buffer;
  try {
    decoded = Buffer.from(key, 'base64');
  } catch {
    throw new PairingLinkError('invalid_daemon_key');
  }
  const canonical = decoded.toString('base64').replace(/=+$/, '');
  if (decoded.byteLength !== 32 || canonical !== key.replace(/=+$/, '')) {
    throw new PairingLinkError('invalid_daemon_key');
  }
  return decoded.toString('base64');
}

function validateRelay(offer: ConnectionOfferV2): ValidatedPairingOffer['relay'] {
  const raw = offer.relay.endpoint;
  if (
    raw !== raw.trim() ||
    raw.length === 0 ||
    raw.length > MAX_ENDPOINT_LENGTH ||
    CONTROL.test(raw) ||
    /[\\/?#@\s]/.test(raw)
  ) {
    throw new PairingLinkError('invalid_relay');
  }
  try {
    const endpoint = normalizeHostPort(raw);
    const { host, isIpv6, port } = parseHostPort(endpoint);
    if (isIpv6) {
      try {
        new URL(`http://[${host}]:${port}`);
      } catch {
        throw new Error('invalid IPv6');
      }
    } else if (!HOSTNAME.test(host) || host.length > 253 || host.includes('..')) {
      throw new Error('invalid hostname');
    }
    return {
      endpoint,
      useTls: offer.relay.useTls ?? shouldUseTlsForDefaultHostedRelay(endpoint),
    };
  } catch {
    throw new PairingLinkError('invalid_relay');
  }
}
