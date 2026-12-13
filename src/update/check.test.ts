import { afterEach, describe, expect, it, vi } from 'vitest';

import { checkForUpdates, isNewer, parseRelease, PROJECT_URL, scheduleUpdateCheck, useUpdate } from './check';

const release = { tag_name: 'v1.10.0', html_url: PROJECT_URL + '/releases/tag/v1.10.0' };

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  useUpdate.setState({ status: 'idle' }, true);
});

describe('release versions', () => {
  it.each([
    ['1.9.9', 'v1.10.0', true],
    ['v1.9.0', '1.9.1', true],
    ['1.9.0', '2.0.0', true],
    ['1.9.0', 'v1.9.0', false],
    ['2.0.0', 'v1.99.99', false],
    ['1.0', 'v2.0.0', false],
    ['1.0.0', 'v2.0.0-beta', false],
    ['1.0.0', 'v2.01.0', false],
  ])('compares %s with %s', (current, remote, expected) => {
    expect(isNewer(current, remote)).toBe(expected);
  });

  it('ignores invalid versions and rejects missing fields or unrelated URLs', () => {
    expect(parseRelease('1.0.0', { ...release, tag_name: 'preview' }).status).toBe('latest');
    for (const data of [null, {}, { tag_name: release.tag_name }, { html_url: release.html_url }, { ...release, html_url: 'file:///tmp' }]) {
      expect(parseRelease('1.0.0', data).status).toBe('failed');
    }
  });
});

describe('update checks', () => {
  it('skips development startup but allows manual checks and stores the result', async () => {
    vi.useFakeTimers();
    const request = vi.fn().mockResolvedValue({ status: 200, json: async () => release });
    vi.stubGlobal('fetch', request);
    scheduleUpdateCheck('0.0.0', vi.fn());
    await vi.runAllTimersAsync();
    expect(request).not.toHaveBeenCalled();
    await checkForUpdates('0.0.0');
    expect(request).toHaveBeenCalledWith('https://api.github.com/repos/EvATive7/Tether/releases/latest', {
      headers: { Accept: 'application/vnd.github+json' }, credentials: 'omit', signal: expect.any(AbortSignal),
    });
    expect(useUpdate.getState()).toEqual({ status: 'available', release: { tag: release.tag_name, url: release.html_url } });
  });

  it('delays startup and notifies only once across remounts', async () => {
    vi.useFakeTimers();
    const request = vi.fn().mockResolvedValue({ status: 200, json: async () => release });
    vi.stubGlobal('fetch', request);
    const notify = vi.fn();
    scheduleUpdateCheck('1.0.0', notify);
    scheduleUpdateCheck('1.0.0', notify);
    expect(request).not.toHaveBeenCalled();
    await vi.runAllTimersAsync();
    expect(request).toHaveBeenCalledTimes(1);
    expect(notify).toHaveBeenCalledWith({ tag: release.tag_name, url: release.html_url });
  });

  it.each([201, 404, 503])('rejects HTTP %i', async (status) => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ status, json: async () => release }));
    expect(await checkForUpdates('1.0.0')).toEqual({ status: 'failed' });
  });

  it('aborts stalled checks after eight seconds', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('fetch', vi.fn((_, { signal }) => new Promise((_, reject) => signal.addEventListener('abort', reject))));
    const result = checkForUpdates('1.0.0');
    expect(useUpdate.getState().status).toBe('checking');
    await vi.advanceTimersByTimeAsync(8000);
    expect(await result).toEqual({ status: 'failed' });
  });
});
