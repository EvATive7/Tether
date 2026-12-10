import { CameraView, type BarcodeScanningResult, useCameraPermissions } from 'expo-camera';
import { router } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { X } from 'lucide-react-native';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, AppState, Linking, StyleSheet, Text, TextInput, View } from 'react-native';
import Animated, { FadeIn, useAnimatedStyle, useSharedValue, withRepeat, withSequence, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { CredentialVaultError } from '@/paseo/credentials';
import { PairingConnectionError } from '@/paseo/connection-pool';
import { PairingLinkError, parsePairingLink } from '@/paseo/pairing';
import { connectionPool } from '@/paseo/runtime';
import { radius, type, useTheme } from '@/theme';
import { haptic } from '@/ui/haptics';
import { Sheet } from '@/ui/Sheet';
import { Tap } from '@/ui/Tap';
import { toast } from '@/ui/Toast';

const FRAME = 248;

/** 扫描并验证 Paseo 配对二维码；凭据只会在受保护握手成功后落盘。 */
export default function ScanScreen() {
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
      toast(error instanceof PairingLinkError ? error.message : '这不是 Paseo 配对二维码');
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
          <Tap haptics="tap" onPress={() => router.back()} style={styles.close} hitSlop={10} accessibilityLabel="关闭">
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
          <Text style={[type.body, styles.hint]}>扫描电脑上 Paseo 的配对二维码</Text>
          <Text style={[type.caption, styles.subhint]}>在电脑上运行 paseo daemon pair，或打开 设置 → 设备</Text>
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
                {perm.canAskAgain ? '允许使用相机' : '去设置里打开相机权限'}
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
  const { c } = useTheme();
  const visible = pairLink !== null;
  const [name, setName] = useState('新电脑');
  const [password, setPassword] = useState('');
  const [passwordRequired, setPasswordRequired] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const attempt = useRef(0);

  useEffect(() => () => {
    attempt.current += 1;
  }, []);

  const save = async (allowConnectionChange = false) => {
    if (!pairLink || saving) return;
    const currentAttempt = ++attempt.current;
    setSaving(true);
    setErrorMessage(null);
    try {
      await connectionPool.pair({
        link: pairLink,
        displayName: name.trim() || '新电脑',
        ...(password ? { password } : {}),
        ...(allowConnectionChange ? { allowConnectionChange: true } : {}),
      });
      if (attempt.current !== currentAttempt) return;
      haptic.success();
      toast('已安全添加');
      router.back();
    } catch (error) {
      if (attempt.current !== currentAttempt) return;
      if (error instanceof CredentialVaultError && error.code === 'confirmation_required') {
        setSaving(false);
        Alert.alert(
          '安全信息已变化',
          '这台电脑的加密密钥或中继地址与之前保存的不一致。请只在你确认电脑已重新配对时继续。',
          [
            { text: '取消', style: 'cancel' },
            { text: '确认并替换', style: 'destructive', onPress: () => void save(true) },
          ],
        );
        return;
      }
      if (
        error instanceof PairingConnectionError &&
        (error.code === 'password_required' || error.code === 'incorrect_password')
      ) {
        setPasswordRequired(true);
      }
      haptic.warn();
      setErrorMessage(error instanceof Error ? error.message : '无法添加这台电脑');
    } finally {
      if (attempt.current === currentAttempt) setSaving(false);
    }
  };

  return (
    <Sheet visible={visible} onClose={saving ? () => undefined : onCancel} title="已找到电脑">
      <Animated.View entering={FadeIn} style={{ gap: 12, paddingHorizontal: 4, paddingBottom: 4 }}>
        <Text style={[type.bodySmall, { color: c.textSecondary, textAlign: 'center' }]}>连接成功后会安全保存这台电脑，并在后台保持连接</Text>
        <TextInput
          value={name}
          onChangeText={setName}
          selectTextOnFocus
          editable={!saving}
          style={[type.body, styles.input, { color: c.text, backgroundColor: c.elevated }]}
          cursorColor={c.accent}
          selectionColor={c.selection}
          selectionHandleColor={c.accent}
          returnKeyType={passwordRequired ? 'next' : 'done'}
          onSubmitEditing={passwordRequired ? undefined : () => void save()}
        />
        {passwordRequired ? (
          <TextInput
            value={password}
            onChangeText={setPassword}
            editable={!saving}
            secureTextEntry
            autoCapitalize="none"
            autoCorrect={false}
            placeholder="电脑密码"
            placeholderTextColor={c.textTertiary}
            style={[type.body, styles.input, { color: c.text, backgroundColor: c.elevated }]}
            cursorColor={c.accent}
            selectionColor={c.selection}
            selectionHandleColor={c.accent}
            returnKeyType="done"
            onSubmitEditing={() => void save()}
          />
        ) : null}
        {errorMessage ? (
          <Text style={[type.bodySmall, { color: c.danger, textAlign: 'center' }]}>{errorMessage}</Text>
        ) : null}
        <Tap
          haptics={saving ? false : 'light'}
          disabled={saving}
          onPress={() => void save()}
          style={[styles.primary, { backgroundColor: c.ink, opacity: saving ? 0.68 : 1 }]}
        >
          {saving ? (
            <ActivityIndicator color={c.onInk} />
          ) : (
            <Text style={[type.body, { color: c.onInk, fontWeight: '600' }]}>安全添加</Text>
          )}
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
