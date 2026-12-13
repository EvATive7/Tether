import type { ProviderQuota, ProviderUsageWindow, QuotaDisplay, UsageTone } from '@/types';

/** ≥95% 危险、≥80% 警告，其余正常。 */
export function usageTone(percent: number): Exclude<UsageTone, 'ok'> {
  if (percent >= 95) return 'danger';
  if (percent >= 80) return 'warning';
  return 'default';
}

/** 窗口的已用百分比：优先用 daemon 给的 usedPct，否则由 remainingPct 反推。 */
export function windowUsedPercent(window: ProviderUsageWindow): number | undefined {
  if (typeof window.usedPct === 'number' && Number.isFinite(window.usedPct)) return clampPercent(window.usedPct);
  if (typeof window.remainingPct === 'number' && Number.isFinite(window.remainingPct)) {
    return clampPercent(100 - window.remainingPct);
  }
  return undefined;
}

/** 窗口剩余百分比，同样两个字段取其一。 */
export function windowRemainingPercent(window: ProviderUsageWindow): number | undefined {
  if (typeof window.remainingPct === 'number' && Number.isFinite(window.remainingPct)) return clampPercent(window.remainingPct);
  const used = windowUsedPercent(window);
  return used === undefined ? undefined : clampPercent(100 - used);
}

/** 窗口按所选口径显示的百分比；缺少一个字段时由另一个字段反推。 */
export function windowDisplayPercent(window: ProviderUsageWindow, mode: QuotaDisplay): number | undefined {
  return mode === 'used' ? windowUsedPercent(window) : windowRemainingPercent(window);
}

/** 窗口着色始终根据已用百分比判断，不随展示口径改变。 */
export function windowTone(window: ProviderUsageWindow): Exclude<UsageTone, 'ok'> {
  if (window.tone === 'warning' || window.tone === 'danger') return window.tone;
  if (window.tone === 'default') return 'default';
  const used = windowUsedPercent(window);
  return used === undefined ? 'default' : usageTone(used);
}

/** 该 Provider 是否有可显示的额度窗口。 */
export function hasQuotaWindows(quota: ProviderQuota | undefined): boolean {
  if (!quota || quota.status === 'unavailable') return false;
  return quota.windows.some((window) => windowUsedPercent(window) !== undefined);
}

/** 设置页每个 Provider 始终选择剩余最少的窗口，再按所选口径返回百分比。 */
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
