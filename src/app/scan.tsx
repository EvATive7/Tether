import { CameraView, type BarcodeScanningResult, useCameraPermissions } from 'expo-camera';
import { router } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import X from 'lucide-react-native/icons/x';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, AppState, Linking, StyleSheet, Text, TextInput, View } from 'react-native';
import Animated, { FadeIn, useAnimatedStyle, useSharedValue, withRepeat, withSequence, withTiming } from 'react-native-reanimated';
import { useTranslation } from 'react-i18next';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { errorCodeOf, errorKey } from '@/i18n/errors';
import { parsePairingLink } from '@/paseo/pairing';
import { usePairingForm } from '@/paseo/use-pairing-form';
import { radius, type, useTheme } from '@/theme';
import { haptic } from '@/ui/haptics';
import { Sheet } from '@/ui/Sheet';
import { Tap } from '@/ui/Tap';
import { toast } from '@/ui/Toast';

const FRAME = 248;

/** 扫描并验证 Paseo 配对二维码；凭据只会在受保护握手成功后落盘。 */
export default function ScanScreen() {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const [perm, requestPerm, getPerm] = useCameraPermissions();
  const [pairLink, setPairLink] = useState<string | null>(null);
  const locked = useRef(false);
  const unlockTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // 从系统设置回来时重新检查相机权限，避免仍停在“去设置”提示上
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') getPerm().catch(() => {});
    });
    return () => {
      sub.remove();
      if (unlockTimer.current) clearTimeout(unlockTimer.current);
    };
  }, [getPerm]);

  const onFound = ({ data }: BarcodeScanningResult) => {
    if (locked.current) return;
    locked.current = true;
    try {
      parsePairingLink(data);
      haptic.success();
      setPairLink(data);
    } catch (error) {
      haptic.warn();
      const code = errorCodeOf(error);
      toast(code ? t(errorKey(code)) : t('scan.notPairingCode'));
      if (unlockTimer.current) clearTimeout(unlockTimer.current);
      unlockTimer.current = setTimeout(() => {
        unlockTimer.current = null;
        locked.current = false;
      }, 1200);
    }
  };

  const pulse = useSharedValue(1);
  useEffect(() => {
    pulse.set(withRepeat(withSequence(withTiming(1.03, { duration: 900 }), withTiming(1, { duration: 900 })), -1));
  }, [pulse]);
  const frameStyle = useAnimatedStyle(() => ({ transform: [{ scale: pulse.get() }] }));

  return (
    <View style={styles.root}>
      <StatusBar style="light" />
      {perm?.granted ? (
        <CameraView
          style={StyleSheet.absoluteFill}
          facing="back"
          barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
          onBarcodeScanned={pairLink ? undefined : onFound}
        />
      ) : null}

      <View style={[styles.overlay, { paddingTop: insets.top }]} pointerEvents="box-none">
        <View style={styles.top}>
          <Tap haptics="tap" onPress={() => router.back()} style={styles.close} hitSlop={10} accessibilityLabel={t('common.close')}>
            <X size={24} color="#fff" />
          </Tap>
        </View>

        <View style={styles.center} pointerEvents="none">
          <Animated.View style={[styles.frame, frameStyle]}>
            <Corner style={{ top: 0, left: 0 }} r={0} />
            <Corner style={{ top: 0, right: 0 }} r={90} />
            <Corner style={{ bottom: 0, right: 0 }} r={180} />
            <Corner style={{ bottom: 0, left: 0 }} r={270} />
          </Animated.View>
          <Text style={[type.body, styles.hint]}>{t('scan.hint')}</Text>
          <Text style={[type.caption, styles.subhint]}>{t('scan.subhint')}</Text>
        </View>

        <View style={[styles.bottom, { paddingBottom: insets.bottom + 24 }]}>
          {perm && !perm.granted ? (
            // 被永久拒绝后系统不会再弹窗，只能去设置里打开
            <Tap
              haptics="light"
              onPress={() => (perm.canAskAgain ? requestPerm() : Linking.openSettings())}
              style={styles.pill}
            >
              <Text style={[type.body, { color: '#111', fontWeight: '600' }]}>
                {perm.canAskAgain ? t('scan.allowCamera') : t('scan.openSettings')}
              </Text>
            </Tap>
          ) : null}
        </View>
      </View>

      <NameSheet
        key={pairLink ?? 'no-pair-link'}
        pairLink={pairLink}
        onCancel={() => {
          setPairLink(null);
          locked.current = false;
        }}
      />
    </View>
  );
}

function Corner({ style, r }: { style: object; r: number }) {
  return <View style={[styles.corner, style, { transform: [{ rotate: `${r}deg` }] }]} />;
}

function NameSheet({ pairLink, onCancel }: { pairLink: string | null; onCancel: () => void }) {
  const { t } = useTranslation();
  const { c } = useTheme();
  const visible = pairLink !== null;
  const form = usePairingForm({
    visible,
    link: pairLink,
    onClose: onCancel,
    onSuccess: () => {
      haptic.success();
      toast(t('host.added'));
      router.back();
    },
  });

  return (
    <Sheet visible={visible} onClose={form.cancel} title={t('host.found')}>
      <Animated.View entering={FadeIn} style={{ gap: 12, paddingHorizontal: 4, paddingBottom: 4 }}>
        <Text style={[type.bodySmall, { color: c.textSecondary, textAlign: 'center' }]}>{t('host.saveInfo')}</Text>
        <TextInput
          value={form.name}
          onChangeText={form.setName}
          selectTextOnFocus
          editable={!form.saving}
          style={[type.body, styles.input, { color: c.text, backgroundColor: c.elevated }]}
          cursorColor={c.accent}
          selectionColor={c.selection}
          selectionHandleColor={c.accent}
          returnKeyType={form.passwordRequired ? 'next' : 'done'}
          onSubmitEditing={form.passwordRequired ? undefined : () => void form.save()}
        />
        {form.passwordRequired ? (
          <TextInput
            value={form.password}
            onChangeText={form.setPassword}
            editable={!form.saving}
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
            onSubmitEditing={() => void form.save()}
          />
        ) : null}
        {form.errorMessage ? <Text style={[type.bodySmall, { color: c.danger, textAlign: 'center' }]}>{form.errorMessage}</Text> : null}
        <Tap
          haptics={form.saving ? false : 'light'}
          disabled={form.saving}
          onPress={() => void form.save()}
          style={[styles.primary, { backgroundColor: c.ink, opacity: form.saving ? 0.68 : 1 }]}
        >
          {form.saving ? <ActivityIndicator color={c.onInk} /> : <Text style={[type.body, { color: c.onInk, fontWeight: '600' }]}>{t('host.safeAdd')}</Text>}
        </Tap>
      </Animated.View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#000' },
  overlay: { ...StyleSheet.absoluteFill, justifyContent: 'space-between' },
  top: { flexDirection: 'row', paddingHorizontal: 8 },
  close: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  center: { alignItems: 'center', gap: 10, paddingHorizontal: 24 },
  frame: { width: FRAME, height: FRAME, marginBottom: 18 },
  corner: {
    position: 'absolute',
    width: 36,
    height: 36,
    borderTopWidth: 4,
    borderLeftWidth: 4,
    borderColor: '#fff',
    borderTopLeftRadius: 18,
  },
  hint: { color: '#fff' },
  subhint: { color: 'rgba(255,255,255,0.65)', textAlign: 'center' },
  bottom: { alignItems: 'center', gap: 12, minHeight: 70 },
  pill: { backgroundColor: '#fff', paddingHorizontal: 22, height: 46, borderRadius: radius.pill, justifyContent: 'center' },
  input: { borderRadius: radius.md, paddingHorizontal: 14, height: 50 },
  primary: { height: 48, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center' },
});
