import { describe, expect, it } from 'vitest';

import { contextUsagePercent, hasQuotaWindows, hasUsageDetails, usageTone, windowRemainingPercent, windowTone, windowUsedPercent } from './usage';
import type { ProviderQuota, ProviderUsageWindow } from '@/types';

describe('context usage', () => {
  it('computes the used percentage', () => {
    expect(contextUsagePercent({ contextWindowUsedTokens: 50, contextWindowMaxTokens: 200 })).toBe(25);
    expect(contextUsagePercent({ contextWindowUsedTokens: 199, contextWindowMaxTokens: 200 })).toBe(100);
    expect(contextUsagePercent({ contextWindowUsedTokens: 0, contextWindowMaxTokens: 200 })).toBe(0);
  });

  it('returns nothing when either side is missing', () => {
    expect(contextUsagePercent(undefined)).toBeUndefined();
    expect(contextUsagePercent({ contextWindowUsedTokens: 10 })).toBeUndefined();
    expect(contextUsagePercent({ contextWindowMaxTokens: 200 })).toBeUndefined();
    expect(contextUsagePercent({ contextWindowUsedTokens: 10, contextWindowMaxTokens: 0 })).toBeUndefined();
  });

  it('escalates the tone at 80% and 95%', () => {
    expect(usageTone(0)).toBe('default');
    expect(usageTone(79)).toBe('default');
    expect(usageTone(80)).toBe('warning');
    expect(usageTone(94)).toBe('warning');
    expect(usageTone(95)).toBe('danger');
    expect(usageTone(100)).toBe('danger');
  });

  it('knows when there is something to show in the details sheet', () => {
    expect(hasUsageDetails(undefined)).toBe(false);
    expect(hasUsageDetails({ contextWindowUsedTokens: 10, contextWindowMaxTokens: 20 })).toBe(false);
    expect(hasUsageDetails({ outputTokens: 0 })).toBe(true);
    expect(hasUsageDetails({ totalCostUsd: 0.42 })).toBe(true);
  });
});

describe('quota windows', () => {
  const window = (partial: Partial<ProviderUsageWindow>): ProviderUsageWindow => ({ id: 'w', label: 'Window', ...partial });

  it('reads used and remaining percentages from either field', () => {
    expect(windowUsedPercent(window({ usedPct: 42 }))).toBe(42);
    expect(windowUsedPercent(window({ remainingPct: 42 }))).toBe(58);
    expect(windowRemainingPercent(window({ remainingPct: 42 }))).toBe(42);
    expect(windowRemainingPercent(window({ usedPct: 42 }))).toBe(58);
    expect(windowUsedPercent(window({}))).toBeUndefined();
  });

  it('prefers the daemon tone and otherwise derives one', () => {
    expect(windowTone(window({ usedPct: 10, tone: 'danger' }))).toBe('danger');
    expect(windowTone(window({ usedPct: 10 }))).toBe('default');
    expect(windowTone(window({ usedPct: 85 }))).toBe('warning');
    expect(windowTone(window({ remainingPct: 2 }))).toBe('danger');
  });

  it('hides providers without usable windows', () => {
    const base: ProviderQuota = { providerId: 'p', displayName: 'P', status: 'available', windows: [] };
    expect(hasQuotaWindows(undefined)).toBe(false);
    expect(hasQuotaWindows(base)).toBe(false);
    expect(hasQuotaWindows({ ...base, windows: [window({})] })).toBe(false);
    expect(hasQuotaWindows({ ...base, windows: [window({ usedPct: 20 })] })).toBe(true);
    expect(hasQuotaWindows({ ...base, status: 'unavailable', windows: [window({ usedPct: 20 })] })).toBe(false);
  });
});
