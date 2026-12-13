import RefreshCw from 'lucide-react-native/icons/refresh-cw';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { QuotaCard, useSettingsQuota } from '@/chat/Quota';
import { hasQuotaWindows } from '@/chat/usage';
import { type, useTheme } from '@/theme';
import { useApp } from '@/store/app';
import type { QuotaDisplay } from '@/types';
import { haptic } from '@/ui/haptics';
import { ScreenHeader } from '@/ui/ScreenHeader';
import { Tap } from '@/ui/Tap';
import { toast } from '@/ui/Toast';
import { paseoDataRuntime } from '@/paseo/data-runtime';

export default function UsageScreen() {
  const { t } = useTranslation();
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const display = useApp((s) => s.settings.quotaDisplay);
  const setSettings = useApp((s) => s.setSettings);
  const { quotas, loading, failed, refresh } = useSettingsQuota();
  const visible = quotas.filter(hasQuotaWindows);
  const chooseDisplay = (next: QuotaDisplay) => {
    if (next === display) return;
    haptic.tap();
    setSettings({ quotaDisplay: next });
    void paseoDataRuntime.persistSettings({ quotaDisplay: next }).catch(() => toast(t('settings.saveFailed')));
  };
  return (
    <View style={styles.root}>
      <ScreenHeader
        title={t('usage.quota')}
        action={
          <Tap
            haptics="tap"
            accessibilityLabel={t('usage.refresh')}
            disabled={loading || !refresh}
            onPress={refresh}
            style={styles.refresh}
          >
            {loading ? <ActivityIndicator size="small" color={c.accent} /> : (
              <RefreshCw size={20} color={refresh ? c.text : c.textTertiary} strokeWidth={1.9} />
            )}
          </Tap>
        }
      />
      <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: insets.bottom + 32, gap: 16 }}>
        <View style={[styles.segment, { backgroundColor: c.surface, borderColor: c.border }]}>
          {(['used', 'remaining'] as QuotaDisplay[]).map((mode) => {
            const selected = display === mode;
            return (
              <Tap
                key={mode}
                haptics={false}
                accessibilityRole="button"
                accessibilityState={{ selected }}
                onPress={() => chooseDisplay(mode)}
                style={[styles.segmentButton, { backgroundColor: selected ? c.ink : c.elevated }]}
              >
                <Text style={[type.bodySmall, { color: selected ? c.onInk : c.text, fontWeight: '600', textAlign: 'center' }]}>
                  {t(mode === 'used' ? 'usage.usedLabel' : 'usage.remainingLabel')}
                </Text>
              </Tap>
            );
          })}
        </View>
        {!loading && (failed || !visible.length) ? (
          <Text style={[type.bodySmall, { color: c.textSecondary, textAlign: 'center' }]}>
            {failed ? t('usage.quotaFailed') : t('usage.quotaEmpty')}
          </Text>
        ) : null}
        {visible.map((quota) => <QuotaCard key={quota.providerId} quota={quota} display={display} />)}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  refresh: { width: 46, height: 46, alignItems: 'center', justifyContent: 'center' },
  segment: { flexDirection: 'row', gap: 8, padding: 8, borderRadius: 18, borderWidth: StyleSheet.hairlineWidth },
  segmentButton: { flex: 1, minHeight: 40, paddingHorizontal: 10, paddingVertical: 8, borderRadius: 999, alignItems: 'center', justifyContent: 'center' },
});
