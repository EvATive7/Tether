import type { ProviderQuota, ProviderUsageWindow, QuotaDisplay, UsageTone } from '@/types';

/** Danger at 95%, warning at 80%, normal below that. */
export function usageTone(percent: number): Exclude<UsageTone, 'ok'> {
  if (percent >= 95) return 'danger';
  if (percent >= 80) return 'warning';
  return 'default';
}

/** Prefer daemon usedPct or derive it from remainingPct. */
export function windowUsedPercent(window: ProviderUsageWindow): number | undefined {
  if (typeof window.usedPct === 'number' && Number.isFinite(window.usedPct)) return clampPercent(window.usedPct);
  if (typeof window.remainingPct === 'number' && Number.isFinite(window.remainingPct)) {
    return clampPercent(100 - window.remainingPct);
  }
  return undefined;
}

/** Resolve remaining percentage from the same two fields. */
export function windowRemainingPercent(window: ProviderUsageWindow): number | undefined {
  if (typeof window.remainingPct === 'number' && Number.isFinite(window.remainingPct)) return clampPercent(window.remainingPct);
  const used = windowUsedPercent(window);
  return used === undefined ? undefined : clampPercent(100 - used);
}

/** Return the selected percentage, deriving missing values from the other field. */
export function windowDisplayPercent(window: ProviderUsageWindow, mode: QuotaDisplay): number | undefined {
  return mode === 'used' ? windowUsedPercent(window) : windowRemainingPercent(window);
}

/** Always color by usage regardless of display mode. */
export function windowTone(window: ProviderUsageWindow): Exclude<UsageTone, 'ok'> {
  if (window.tone === 'warning' || window.tone === 'danger') return window.tone;
  if (window.tone === 'default') return 'default';
  const used = windowUsedPercent(window);
  return used === undefined ? 'default' : usageTone(used);
}

/** Whether the provider has displayable quota windows. */
export function hasQuotaWindows(quota: ProviderQuota | undefined): boolean {
  if (!quota || quota.status === 'unavailable') return false;
  return quota.windows.some((window) => windowUsedPercent(window) !== undefined);
}

/** In settings, show the selected metric for each provider's least remaining window. */
export function quotaSummary(quotas: ProviderQuota[], mode: QuotaDisplay = 'used') {
  return quotas.filter(hasQuotaWindows).map((quota) => {
    const tightest = quota.windows
      .map((window) => ({ window, remaining: windowRemainingPercent(window) }))
      .filter((entry): entry is { window: ProviderUsageWindow; remaining: number } => entry.remaining !== undefined)
      .sort((a, b) => a.remaining - b.remaining)[0]?.window;
    return {
      provider: quota.displayName.replace(/\s+\([^()]*@[^()]*\)$/, ''),
      percent: tightest ? windowDisplayPercent(tightest, mode) : 0,
    };
  });
}

function clampPercent(value: number): number {
  return Math.max(0, Math.min(100, Math.round(value)));
}
