import { CameraView, type BarcodeScanningResult, useCameraPermissions } from 'expo-camera';
import { router } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import X from 'lucide-react-native/icons/x';
import { useEffect, useRef, useState } from 'react';
import { AppState, Linking, StyleSheet, Text, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withRepeat, withSequence, withTiming } from 'react-native-reanimated';
import { useTranslation } from 'react-i18next';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { errorCodeOf, errorKey } from '@/i18n/errors';
import { parsePairingLink } from '@/paseo/pairing';
import { radius, type } from '@/theme';
import { haptic } from '@/ui/haptics';
import { PairingSheet } from '@/ui/PairingSheet';
import { Tap } from '@/ui/Tap';
import { toast } from '@/ui/Toast';

const FRAME = 248;

/** Scan and validate a Paseo QR code. Persist credentials only after a successful secure handshake. */
export default function ScanScreen() {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const [perm, requestPerm, getPerm] = useCameraPermissions();
  const [pairLink, setPairLink] = useState<string | null>(null);
  const locked = useRef(false);
  const unlockTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Recheck camera permission on return from settings to clear stale prompts.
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
      setPairLink(data);
    } catch (error) {
      haptic.reject();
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
          <Tap onPress={() => router.back()} style={styles.close} hitSlop={10} accessibilityLabel={t('common.close')}>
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
            // Only system settings can restore access after permanent denial.
            <Tap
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

      <PairingSheet
        key={pairLink ?? 'no-pair-link'}
        visible={pairLink !== null}
        link={pairLink}
        onClose={() => {
          setPairLink(null);
          locked.current = false;
        }}
        onSuccess={() => {
          haptic.confirm();
          toast(t('host.added'));
          router.back();
        }}
      />
    </View>
  );
}

function Corner({ style, r }: { style: object; r: number }) {
  return <View style={[styles.corner, style, { transform: [{ rotate: `${r}deg` }] }]} />;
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
});
