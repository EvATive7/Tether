import { redirectPairingIntent } from '../paseo/pairing-intent';

export function redirectSystemPath({ path }: { path: string; initial: boolean }) {
  return redirectPairingIntent(path);
}
