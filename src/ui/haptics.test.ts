import { beforeEach, describe, expect, it, vi } from 'vitest';
import { haptic } from './haptics';

const { platform, settings, perform, selection } = vi.hoisted(() => ({
  platform: { OS: 'android', Version: 34 },
  settings: { haptics: true },
  perform: vi.fn(async (_effect: string) => {}),
  selection: vi.fn(async () => {}),
}));

vi.mock('react-native', () => ({ Platform: platform }));
vi.mock('@/store/app', () => ({ useApp: { getState: () => ({ settings }) } }));
vi.mock('expo-haptics', () => ({
  AndroidHaptics: {
    Clock_Tick: 'clock-tick', Context_Click: 'context-click', Segment_Tick: 'segment-tick',
    Toggle_On: 'toggle-on', Toggle_Off: 'toggle-off', Confirm: 'confirm', Reject: 'reject', Long_Press: 'long-press',
  },
  performAndroidHapticsAsync: perform,
  selectionAsync: selection,
}));

beforeEach(() => {
  vi.clearAllMocks();
  settings.haptics = true;
  platform.OS = 'android';
  platform.Version = 34;
});

describe('semantic haptics', () => {
  it.each([
    [34, 'segment-tick', 'toggle-on', 'toggle-off', 'confirm', 'reject'],
    [31, 'clock-tick', 'clock-tick', 'clock-tick', 'confirm', 'reject'],
    [29, 'clock-tick', 'clock-tick', 'clock-tick', 'context-click', 'context-click'],
  ] as const)('selects supported effects on API %i', (api, tick, on, off, confirm, reject) => {
    platform.Version = api;
    haptic.selection();
    haptic.tick();
    haptic.toggleOn();
    haptic.toggleOff();
    haptic.send();
    haptic.confirm();
    haptic.reject();
    haptic.longPress();
    expect(perform.mock.calls.flat()).toEqual([tick, tick, on, off, confirm, confirm, reject, 'long-press']);
    expect(selection).not.toHaveBeenCalled();
  });

  it('stays silent on all platforms when disabled', () => {
    settings.haptics = false;
    for (const os of ['android', 'ios']) {
      platform.OS = os;
      for (const play of Object.values(haptic)) play();
    }
    expect(perform).not.toHaveBeenCalled();
    expect(selection).not.toHaveBeenCalled();
  });

  it.each([
    ['tick', 'segment-tick', 'clock-tick'],
    ['toggleOn', 'toggle-on', 'clock-tick'],
    ['confirm', 'confirm', 'context-click'],
    ['reject', 'reject', 'context-click'],
  ] as const)('retries %s once with its basic fallback', async (action, primary, fallback) => {
    perform.mockRejectedValueOnce(new Error('unsupported')).mockRejectedValueOnce(new Error('unsupported'));
    haptic[action]();
    await Promise.resolve();
    expect(perform.mock.calls.flat()).toEqual([primary, fallback]);
  });

  it('does not repeat an already downgraded effect', async () => {
    platform.Version = 29;
    perform.mockRejectedValueOnce(new Error('unsupported'));
    haptic.selection();
    await Promise.resolve();
    expect(perform.mock.calls.flat()).toEqual(['clock-tick']);
  });

  it('checks the setting again before a delayed fallback', async () => {
    perform.mockRejectedValueOnce(new Error('unsupported'));
    haptic.confirm();
    settings.haptics = false;
    await Promise.resolve();
    expect(perform).toHaveBeenCalledTimes(1);
  });

  it('keeps the light selection effect on iOS', () => {
    platform.OS = 'ios';
    haptic.send();
    expect(selection).toHaveBeenCalledTimes(1);
    expect(perform).not.toHaveBeenCalled();
  });
});
