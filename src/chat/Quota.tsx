import { useTranslation } from 'react-i18next';
import { StyleSheet, Text, View } from 'react-native';

import { activeLocale } from '@/i18n';
import { formatRelativeTime } from '@/i18n/time';
import { paseoDataRuntime } from '@/paseo/data-runtime';
import { radius, type, useTheme } from '@/theme';
import type { ProviderQuota, UsageTone } from '@/types';
import { hasQuotaWindows, windowRemainingPercent, windowTone, windowUsedPercent } from './usage';
import { useNow } from './use-now';

/** 拉一次额度：失败就当没有额度数据，不打扰用户。 */
export function loadQuota(hostId: string | undefined, force = false): void {
  if (!hostId) return;
  void paseoDataRuntime.loadProviderQuota(hostId, { force }).catch(() => undefined);
}

function toneColor(tone: Exclude<UsageTone, 'ok'>, palette: ReturnType<typeof useTheme>['c']): string {
  if (tone === 'danger') return palette.danger;
  if (tone === 'warning') return palette.warn;
  return palette.accent;
}

/** 额度窗口：进度条 + 剩余百分比 + 重置时间。没有可用数据时什么都不渲染。 */
export function QuotaWindows({ quota }: { quota: ProviderQuota }) {
  const { t } = useTranslation();
  const { c } = useTheme();
  const locale = activeLocale();
  const now = useNow();
  if (!hasQuotaWindows(quota)) return null;
  return (
    <View style={styles.root}>
      {quota.windows.map((window) => {
        const used = windowUsedPercent(window);
        if (used === undefined) return null;
        const remaining = windowRemainingPercent(window) ?? 0;
        const color = toneColor(windowTone(window), c);
        return (
          <View key={window.id} style={styles.row}>
            <View style={styles.labelRow}>
              <Text numberOfLines={1} style={[type.caption, { color: c.textSecondary, flex: 1 }]}>
                {window.shortLabel || window.label}
              </Text>
              <Text style={[type.caption, { color, fontWeight: '600' }]}>
                {t('usage.remaining', { percent: remaining })}
              </Text>
            </View>
            <View style={[styles.track, { backgroundColor: c.elevated }]}>
              <View style={[styles.fill, { width: `${used}%`, backgroundColor: color }]} />
            </View>
            {window.resetsAt && now > 0 ? (
              <Text style={[type.micro, { color: c.textTertiary }]}>
                {t('usage.resets', { time: formatRelativeTime(window.resetsAt, now, locale) })}
              </Text>
            ) : null}
          </View>
        );
      })}
    </View>
  );
}

/** 模型面板里的紧凑额度行：每个窗口一行文字，超出两个就不显示（面板要保持简洁）。 */
export function QuotaSummary({ quotas }: { quotas: ProviderQuota[] | undefined }) {
  const { t } = useTranslation();
  const { c } = useTheme();
  const locale = activeLocale();
  const now = useNow();
  const quota = quotas?.find((entry) => hasQuotaWindows(entry));
  if (!quota) return null;
  const windows = quota.windows.filter((window) => windowUsedPercent(window) !== undefined).slice(0, 2);
  if (!windows.length) return null;
  return (
    <View style={styles.summary}>
      {windows.map((window) => (
        <Text key={window.id} numberOfLines={1} style={[type.micro, { color: c.textTertiary }]}>
          {`${window.shortLabel || window.label} · ${t('usage.remaining', { percent: windowRemainingPercent(window) ?? 0 })}`}
          {window.resetsAt && now > 0 ? ` · ${t('usage.resets', { time: formatRelativeTime(window.resetsAt, now, locale) })}` : ''}
        </Text>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { gap: 12, paddingVertical: 4 },
  row: { gap: 4 },
  labelRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  track: { height: 6, borderRadius: radius.pill, overflow: 'hidden' },
  fill: { height: 6, borderRadius: radius.pill },
  summary: { gap: 2, paddingHorizontal: 4, paddingBottom: 8 },
});
