import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, Text, View } from 'react-native';

import { activeLocale } from '@/i18n';
import { formatRelativeTime } from '@/i18n/time';
import { paseoDataRuntime } from '@/paseo/data-runtime';
import { useApp } from '@/store/app';
import { radius, type, useTheme } from '@/theme';
import type { ProviderQuota, QuotaDisplay } from '@/types';
import { windowDisplayPercent, windowTone } from './usage';
import { useNow } from './use-now';

/** Settings and details share per-host quotas. Manual refresh bypasses the cache. */
export function useSettingsQuota() {
  const hostId = useApp(({ hosts }) => hosts.find((h) => h.online)?.id ?? hosts[0]?.id);
  const quotas = useApp((s) => hostId ? s.quotaByHost[hostId] : undefined);
  const [request, setRequest] = useState<{ hostId: string }>();
  const [result, setResult] = useState<{ hostId: string; failed: boolean; request?: typeof request }>();

  useEffect(() => {
    if (!hostId) return;
    let active = true;
    void paseoDataRuntime.loadProviderQuota(hostId, { force: request?.hostId === hostId })
      .then(() => {
        if (active) setResult({ hostId, request, failed: false });
      })
      .catch(() => {
        if (active) setResult({ hostId, request, failed: true });
      });
    return () => {
      active = false;
    };
  }, [hostId, request]);

  const settled = result?.hostId === hostId && result?.request === request;
  return {
    quotas: quotas ?? [],
    loading: !!hostId && !settled && (!quotas || request?.hostId === hostId),
    failed: (settled && result?.failed) || quotas?.some((quota) => quota.status === 'error'),
    refresh: hostId ? () => setRequest({ hostId }) : undefined,
  };
}

/** Show all available windows in details and only the first two in the model sheet. */
export function QuotaCard({ quota, compact = false, display = 'used' }: { quota: ProviderQuota; compact?: boolean; display?: QuotaDisplay }) {
  const { t } = useTranslation();
  const { c } = useTheme();
  const locale = activeLocale();
  const now = useNow();
  const windows = quota.windows.filter((window) => windowDisplayPercent(window, display) !== undefined);
  return (
    <View style={[styles.card, { backgroundColor: compact ? c.elevated : c.surface, borderColor: c.border }, compact && styles.compact]}>
      <View style={styles.line}>
        <Text style={[compact ? type.caption : type.body, styles.title, { color: c.text }]}>
          {compact ? t('usage.quota') : quota.displayName}
        </Text>
        {quota.planLabel ? (
          <Text numberOfLines={1} style={[type.caption, styles.plan, { color: c.accent, backgroundColor: c.accentSoft }]}>
            {quota.planLabel}
          </Text>
        ) : null}
      </View>
      {(compact ? windows.slice(0, 2) : windows).map((window) => {
        const percent = windowDisplayPercent(window, display) ?? 0;
        const tone = windowTone(window);
        const color = tone === 'danger' ? c.danger : tone === 'warning' ? c.warn : c.accent;
        const track = (
          <View style={[styles.track, { backgroundColor: compact ? c.borderStrong : c.elevated }, compact && styles.inlineTrack]}>
            <View style={[styles.fill, { width: `${percent}%`, backgroundColor: color }]} />
          </View>
        );
        const reset = window.resetsAt && Number.isFinite(Date.parse(window.resetsAt)) && now > 0
          ? formatRelativeTime(window.resetsAt, now, locale) || new Date(window.resetsAt).toLocaleString(locale, {
              month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit',
            })
          : undefined;
        return (
          <View key={window.id} style={{ gap: compact ? 1 : 6 }}>
            <View style={styles.line}>
              <Text numberOfLines={compact ? 1 : 2} style={[compact ? type.caption : type.bodySmall, { color: c.textSecondary, flex: 1 }]}>
                {compact ? window.shortLabel || window.label : window.label}
              </Text>
              {compact ? track : null}
              <Text style={[type.caption, { color, fontWeight: '600' }]}>
                {t(display === 'used' ? 'usage.used' : 'usage.remaining', { percent })}
              </Text>
            </View>
            {compact ? null : track}
            {reset ? (
              <Text style={[type.micro, { color: c.textTertiary }]}>{t('usage.resets', { time: reset })}</Text>
            ) : null}
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { gap: 16, padding: 16, borderRadius: radius.lg, borderWidth: StyleSheet.hairlineWidth },
  compact: { gap: 8, padding: 12, marginHorizontal: 4, marginBottom: 12, borderRadius: radius.md },
  line: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  title: { flex: 1, fontWeight: '600' },
  plan: { maxWidth: '45%', fontWeight: '600', paddingHorizontal: 8, paddingVertical: 2, borderRadius: radius.pill, overflow: 'hidden' },
  track: { height: 6, borderRadius: radius.pill, overflow: 'hidden' },
  inlineTrack: { flex: 1, height: 4 },
  fill: { height: '100%', borderRadius: radius.pill },
});
