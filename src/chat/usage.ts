import type { AgentUsage, ProviderQuota, ProviderUsageWindow, UsageTone } from '@/types';

/** 上下文用量百分比（0..100）。缺任意一边就返回 undefined：不显示假的 0%。 */
export function contextUsagePercent(usage: AgentUsage | undefined): number | undefined {
  const used = usage?.contextWindowUsedTokens;
  const max = usage?.contextWindowMaxTokens;
  if (typeof used !== 'number' || typeof max !== 'number') return undefined;
  if (!Number.isFinite(used) || !Number.isFinite(max) || max <= 0) return undefined;
  return clampPercent((used / max) * 100);
}

/** ≥95% 危险、≥80% 警告，其余正常。 */
export function usageTone(percent: number): Exclude<UsageTone, 'ok'> {
  if (percent >= 95) return 'danger';
  if (percent >= 80) return 'warning';
  return 'default';
}

/** 有没有值得显示的用量数据（input / output / cost 任意一个）。 */
export function hasUsageDetails(usage: AgentUsage | undefined): boolean {
  if (!usage) return false;
  return [usage.inputTokens, usage.cachedInputTokens, usage.outputTokens, usage.totalCostUsd]
    .some((value) => typeof value === 'number' && Number.isFinite(value));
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

/** 窗口着色：daemon 给了就用它的，否则按已用百分比推断。 */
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

function clampPercent(value: number): number {
  return Math.max(0, Math.min(100, Math.round(value)));
}
