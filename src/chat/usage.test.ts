import { describe, expect, it } from 'vitest';

import { hasQuotaWindows, quotaSummary, usageTone, windowDisplayPercent, windowRemainingPercent, windowTone, windowUsedPercent } from './usage';
import type { ProviderQuota, ProviderUsageWindow } from '@/types';

describe('usage tone', () => {
  it('escalates the tone at 80% and 95%', () => {
    expect(usageTone(0)).toBe('default');
    expect(usageTone(79)).toBe('default');
    expect(usageTone(80)).toBe('warning');
    expect(usageTone(94)).toBe('warning');
    expect(usageTone(95)).toBe('danger');
    expect(usageTone(100)).toBe('danger');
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

  it('displays either side of a window, deriving the missing side', () => {
    const usedOnly = window({ usedPct: 30 });
    const remainingOnly = window({ remainingPct: 25 });
    expect(windowDisplayPercent(usedOnly, 'used')).toBe(30);
    expect(windowDisplayPercent(usedOnly, 'remaining')).toBe(70);
    expect(windowDisplayPercent(remainingOnly, 'used')).toBe(75);
    expect(windowDisplayPercent(remainingOnly, 'remaining')).toBe(25);
  });

  it('prefers the daemon tone and otherwise derives one', () => {
    expect(windowTone(window({ usedPct: 10, tone: 'danger' }))).toBe('danger');
    expect(windowTone(window({ usedPct: 10 }))).toBe('default');
    expect(windowTone(window({ usedPct: 85 }))).toBe('warning');
    expect(windowTone(window({ remainingPct: 2 }))).toBe('danger');
  });

  it('summarizes each provider using its tightest window and the selected display mode', () => {
    const quotas: ProviderQuota[] = [
      { providerId: 'a', displayName: 'A (test@example.com)', status: 'available', windows: [window({ usedPct: 26 }), window({ remainingPct: 80 })] },
      { providerId: 'b', displayName: 'B', status: 'available', windows: [window({ usedPct: 5 }), window({ remainingPct: 0 })] },
    ];
    expect(quotaSummary(quotas, 'used')).toEqual([{ provider: 'A', percent: 26 }, { provider: 'B', percent: 100 }]);
    expect(quotaSummary(quotas, 'remaining')).toEqual([{ provider: 'A', percent: 74 }, { provider: 'B', percent: 0 }]);
  });

  it('derives both display modes when only one percentage field is present', () => {
    const quotas: ProviderQuota[] = [
      { providerId: 'a', displayName: 'Used only', status: 'available', windows: [window({ usedPct: 32 })] },
      { providerId: 'b', displayName: 'Remaining only', status: 'available', windows: [window({ remainingPct: 18 })] },
    ];
    expect(quotaSummary(quotas, 'used')).toEqual([{ provider: 'Used only', percent: 32 }, { provider: 'Remaining only', percent: 82 }]);
    expect(quotaSummary(quotas, 'remaining')).toEqual([{ provider: 'Used only', percent: 68 }, { provider: 'Remaining only', percent: 18 }]);
  });

  it('skips unavailable providers and unusable windows and returns an empty summary without data', () => {
    const hidden: ProviderQuota[] = [
      { providerId: 'a', displayName: 'A', status: 'unavailable', windows: [window({ usedPct: 10 })] },
      { providerId: 'b', displayName: 'B', status: 'available', windows: [window({ usedPct: NaN })] },
      { providerId: 'c', displayName: 'C', status: 'available', windows: [] },
    ];
    expect(quotaSummary([])).toEqual([]);
    expect(quotaSummary(hidden)).toEqual([]);
    expect(quotaSummary([...hidden, { providerId: 'd', displayName: 'D', status: 'available', windows: [window({ usedPct: 30 })] }]))
      .toEqual([{ provider: 'D', percent: 30 }]);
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
