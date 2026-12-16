import { afterEach, describe, expect, it, vi } from 'vitest';

import { handleExitBackPress, shouldDeferExitBackPress } from './exit-confirmation';

describe('handleExitBackPress', () => {
  afterEach(() => vi.useRealTimers());

  it('defers to a visible sheet even when the drawer is closed', () => {
    expect(shouldDeferExitBackPress(false, true)).toBe(true);
  });

  it('shows a toast and consumes the first press', () => {
    vi.useFakeTimers();
    vi.setSystemTime(1_000);

    expect(handleExitBackPress(null, Date.now())).toEqual({
      lastPressAt: 1_000,
      showToast: true,
      allowExit: false,
    });
  });

  it('allows exit on a second press within two seconds', () => {
    vi.useFakeTimers();
    vi.setSystemTime(1_000);
    const first = handleExitBackPress(null, Date.now());
    vi.advanceTimersByTime(1_999);

    expect(handleExitBackPress(first.lastPressAt, Date.now())).toEqual({
      lastPressAt: null,
      showToast: false,
      allowExit: true,
    });
  });

  it('starts a new confirmation after the two-second window expires', () => {
    vi.useFakeTimers();
    vi.setSystemTime(1_000);
    const first = handleExitBackPress(null, Date.now());
    vi.advanceTimersByTime(2_001);

    expect(handleExitBackPress(first.lastPressAt, Date.now())).toEqual({
      lastPressAt: 3_001,
      showToast: true,
      allowExit: false,
    });
  });
});
