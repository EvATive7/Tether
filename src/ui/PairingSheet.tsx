import { useMemo } from 'react';
import { ActivityIndicator, StyleSheet, Text, TextInput, View } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';
import { useTranslation } from 'react-i18next';

import { parsePairingLink } from '@/paseo/pairing';
import { usePairingForm } from '@/paseo/use-pairing-form';
import { radius, type, useTheme } from '@/theme';
import { Sheet } from './Sheet';
import { Tap } from './Tap';

type Props = {
  visible: boolean;
  link: string | null;
  onClose: () => void;
  onSuccess?: () => void;
};

export type PairingForm = ReturnType<typeof usePairingForm>;

/**
 * 配对 Sheet：打开即自动连接，只在电脑要求密码时才出现密码框。
 * 扫描页直接用它；设置页把 `PairingPanel` 放进自己的 Sheet 里复用同一份状态机。
 */
export function PairingSheet({ visible, link, onClose, onSuccess }: Props) {
  const { t } = useTranslation();
  const form = usePairingForm({ visible, link, onClose, onSuccess });
  return (
    <Sheet visible={visible} onClose={form.cancel} title={t('host.found')}>
      <PairingPanel form={form} link={link} />
    </Sheet>
  );
}

/** 配对状态机的界面部分；`form` 来自 `usePairingForm`，取消/关闭由外层的 Sheet 处理。 */
export function PairingPanel({ form, link }: { form: PairingForm; link: string | null }) {
  const { t } = useTranslation();
  const { c } = useTheme();
  const target = useMemo(() => {
    if (!link) return null;
    try {
      return parsePairingLink(link);
    } catch {
      return null;
    }
  }, [link]);
  const canSubmit = form.passwordRequired || form.errorMessage !== null;
  // 按钮可见时只让按钮转圈；只有首次自动探测（还没有按钮）才显示状态行。
  const showStatus = form.saving && !canSubmit;

  return (
    <Animated.View entering={FadeIn} style={styles.body}>
      {target ? (
        <View style={[styles.info, { backgroundColor: c.elevated }]}>
          <InfoRow label={t('pairing.serverId')} value={target.serverId} />
          <InfoRow label={t('pairing.relay')} value={target.relay.endpoint} />
        </View>
      ) : null}
      {showStatus ? (
        <View style={styles.status}>
          <ActivityIndicator color={c.textSecondary} />
          <Text style={[type.bodySmall, { color: c.textSecondary }]}>{t('pairing.connecting')}</Text>
        </View>
      ) : null}
      {form.passwordRequired ? (
        <TextInput
          value={form.password}
          onChangeText={form.setPassword}
          editable={!form.saving}
          autoFocus
          secureTextEntry
          autoCapitalize="none"
          autoCorrect={false}
          placeholder={t('host.password')}
          placeholderTextColor={c.textTertiary}
          style={[type.body, styles.input, { color: c.text, backgroundColor: c.elevated }]}
          cursorColor={c.accent}
          selectionColor={c.selection}
          selectionHandleColor={c.accent}
          returnKeyType="done"
          onSubmitEditing={form.retry}
        />
      ) : null}
      {!form.saving && form.errorMessage ? (
        <Text style={[type.bodySmall, { color: c.danger, textAlign: 'center' }]}>{form.errorMessage}</Text>
      ) : null}
      {canSubmit ? (
        <Tap
          haptics={form.saving ? false : 'light'}
          disabled={form.saving}
          onPress={form.retry}
          style={[styles.primary, { backgroundColor: c.ink, opacity: form.saving ? 0.68 : 1 }]}
        >
          {form.saving ? (
            <ActivityIndicator color={c.onInk} />
          ) : (
            <Text style={[type.body, { color: c.onInk, fontWeight: '600' }]}>
              {form.passwordRequired ? t('pairing.connect') : t('common.retry')}
            </Text>
          )}
        </Tap>
      ) : null}
    </Animated.View>
  );
}

function InfoRow({ label, value }: { label: string; value: string }) {
  const { c } = useTheme();
  return (
    <View style={styles.infoRow}>
      <Text style={[type.caption, { color: c.textTertiary }]}>{label}</Text>
      <Text numberOfLines={1} style={[type.bodySmall, styles.infoValue, { color: c.text }]}>
        {value}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  body: { gap: 12, paddingHorizontal: 4, paddingBottom: 4 },
  info: { borderRadius: radius.md, paddingHorizontal: 14, paddingVertical: 10, gap: 6 },
  infoRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  infoValue: { flexShrink: 1 },
  status: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, minHeight: 44 },
  input: { borderRadius: radius.md, paddingHorizontal: 14, height: 50 },
  primary: { height: 48, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center' },
});
