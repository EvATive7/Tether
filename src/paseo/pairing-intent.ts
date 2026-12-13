import { create } from 'zustand';

import { PairingLinkError, parsePairingLink, type PairingErrorCode } from './pairing';

export type PairingIntent = { link: string; serverId: string; relay: string } | { error: PairingErrorCode };

export function parsePairingIntent(path: string): PairingIntent | null {
  if (!/^paseo:\/\/pair(?=[/?#]|$)/i.test(path)) return null;
  if (!/^paseo:\/\/pair\/?(?:#|$)/i.test(path)) return { error: 'invalid_url' };
  try {
    const { serverId, relay } = parsePairingLink(path);
    return { link: path, serverId, relay: relay.endpoint };
  } catch (error) {
    return { error: error instanceof PairingLinkError ? error.code : 'invalid_url' };
  }
}

// Keep pairing material out of navigation history. Each delivery gets a fresh, single-use ID.
let sequence = 0;
export const usePairingIntent = create<{ id: string; intent: PairingIntent } | null>(() => null);

export function redirectPairingIntent(path: string) {
  const intent = parsePairingIntent(path);
  if (!intent) return path;
  const id = String(++sequence);
  usePairingIntent.setState({ id, intent }, true);
  return '/settings?pairRequest=' + id;
}

export function dismissPairingIntent(id: string) {
  if (usePairingIntent.getState()?.id === id) usePairingIntent.setState(null, true);
}
