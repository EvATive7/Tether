import { create } from 'zustand';

export const PROJECT_URL = 'https://github.com/EvATive7/Tether';
const LATEST_URL = 'https://api.github.com/repos/EvATive7/Tether/releases/latest';

type Release = { tag: string; url: string };
type Result = { status: 'available'; release: Release } | { status: 'latest' | 'failed' };
type State = Result | { status: 'idle' | 'checking' };

export const useUpdate = create<State>(() => ({ status: 'idle' }));

function parseVersion(value: string) {
  if (!/^v?(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(value)) return null;
  const parts = value.replace(/^v/, '').split('.').map(Number);
  return parts.every(Number.isSafeInteger) ? parts : null;
}

export function isNewer(current: string, remote: string): boolean {
  const from = parseVersion(current);
  const to = parseVersion(remote);
  if (!from || !to) return false;
  const index = from.findIndex((part, i) => part !== to[i]);
  return index >= 0 && to[index] > from[index];
}

export function parseRelease(current: string, data: unknown): Result {
  if (!data || typeof data !== 'object' || !('tag_name' in data) || !('html_url' in data)) return { status: 'failed' };
  const { tag_name: tag, html_url: url } = data;
  if (typeof tag !== 'string' || !tag.trim() || typeof url !== 'string' || !url.startsWith(PROJECT_URL + '/releases/tag/')) {
    return { status: 'failed' };
  }
  if (!isNewer(current, tag)) return { status: 'latest' };
  return { status: 'available', release: { tag: tag.startsWith('v') ? tag : 'v' + tag, url } };
}

export async function checkForUpdates(current: string): Promise<Result | undefined> {
  if (useUpdate.getState().status === 'checking') return;
  useUpdate.setState({ status: 'checking' }, true);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  let result: Result;
  try {
    const response = await fetch(LATEST_URL, {
      headers: { Accept: 'application/vnd.github+json' },
      credentials: 'omit',
      signal: controller.signal,
    });
    result = response.status === 200 ? parseRelease(current, await response.json()) : { status: 'failed' };
  } catch {
    result = { status: 'failed' };
  } finally {
    clearTimeout(timer);
  }
  useUpdate.setState(result, true);
  return result;
}

let scheduled = false;

export function scheduleUpdateCheck(current: string, notify: (release: Release) => void) {
  if (scheduled || current === '0.0.0') return;
  scheduled = true;
  setTimeout(async () => {
    // A manual check during startup already populated the same in-memory state.
    if (useUpdate.getState().status !== 'idle') return;
    const result = await checkForUpdates(current);
    if (result?.status === 'available') notify(result.release);
  }, 4000);
}
