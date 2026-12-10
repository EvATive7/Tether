import { CameraView, useCameraPermissions } from 'expo-camera';
import * as Clipboard from 'expo-clipboard';
import { router } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { ClipboardPaste, X } from 'lucide-react-native';
import { useEffect, useRef, useState } from 'react';
import { AppState, Linking, StyleSheet, Text, TextInput, View } from 'react-native';
import Animated, { FadeIn, useAnimatedStyle, useSharedValue, withRepeat, withSequence, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useApp } from '@/store/app';
import { radius, type, useTheme } from '@/theme';
import { haptic } from '@/ui/haptics';
import { Sheet } from '@/ui/Sheet';
import { Tap } from '@/ui/Tap';
import { toast } from '@/ui/Toast';

const FRAME = 248;

/** 扫描 Paseo 的配对二维码（原型：识别到任意二维码都视为配对成功）。 */
export default function ScanScreen() {
  const insets = useSafeAreaInsets();
  const [perm, requestPerm, getPerm] = useCameraPermissions();
  const [found, setFound] = useState(false);
  const locked = useRef(false);

  // 从系统设置回来时重新检查相机权限，避免仍停在“去设置”提示上
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') getPerm().catch(() => {});
    });
    return () => sub.remove();
  }, [getPerm]);

  const onFound = () => {
    if (locked.current) return;
    locked.current = true;
    haptic.success();
    setFound(true);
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
          onBarcodeScanned={found ? undefined : onFound}
        />
      ) : null}

      <View style={[styles.overlay, { paddingTop: insets.top }]} pointerEvents="box-none">
        <View style={styles.top}>
          <Tap onPress={() => router.back()} style={styles.close} hitSlop={10} accessibilityLabel="关闭">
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
          <Tap
            haptics="tap"
            onPress={async () => {
              const s = await Clipboard.getStringAsync().catch(() => '');
              if (s.includes('offer=')) onFound();
              else toast('剪贴板里没有配对链接');
            }}
            style={styles.ghost}
          >
            <ClipboardPaste size={18} color="#fff" />
            <Text style={[type.bodySmall, { color: '#fff' }]}>粘贴配对链接</Text>
          </Tap>
        </View>
      </View>

      <NameSheet
        visible={found}
        onCancel={() => {
          setFound(false);
          locked.current = false;
        }}
      />
    </View>
  );
}

function Corner({ style, r }: { style: object; r: number }) {
  return <View style={[styles.corner, style, { transform: [{ rotate: `${r}deg` }] }]} />;
}

function NameSheet({ visible, onCancel }: { visible: boolean; onCancel: () => void }) {
  const { c } = useTheme();
  const addHost = useApp((s) => s.addHost);
  const [name, setName] = useState('新电脑');
  const [wasVisible, setWasVisible] = useState(visible);
  if (visible !== wasVisible) {
    setWasVisible(visible);
    if (visible) setName('新电脑');
  }
  const save = () => {
    const id = `h-${Date.now().toString(36)}`;
    addHost(
      { id, name: name.trim() || '新电脑', platform: 'windows', online: true, relay: 'relay.paseo.sh' },
      { id: `w-${id}`, hostId: id, name: 'My', path: '~/My' },
    );
    haptic.success();
    toast('已添加');
    router.back();
  };
  return (
    <Sheet visible={visible} onClose={onCancel} title="已找到电脑">
      <Animated.View entering={FadeIn} style={{ gap: 12, paddingHorizontal: 4 }}>
        <Text style={[type.bodySmall, { color: c.textSecondary, textAlign: 'center' }]}>给它起个名字，方便在几台电脑之间切换</Text>
        <TextInput
          value={name}
          onChangeText={setName}
          selectTextOnFocus
          style={[type.body, styles.input, { color: c.text, backgroundColor: c.elevated }]}
          cursorColor={c.accent}
          selectionColor={c.selection}
          selectionHandleColor={c.accent}
          returnKeyType="done"
          onSubmitEditing={save}
        />
        <Tap haptics="light" onPress={save} style={[styles.primary, { backgroundColor: c.ink }]}>
          <Text style={[type.body, { color: c.onInk, fontWeight: '600' }]}>添加</Text>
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
  bottom: { alignItems: 'center', gap: 12 },
  pill: { backgroundColor: '#fff', paddingHorizontal: 22, height: 46, borderRadius: radius.pill, justifyContent: 'center' },
  ghost: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 18,
    height: 44,
    borderRadius: radius.pill,
    backgroundColor: 'rgba(255,255,255,0.16)',
  },
  input: { borderRadius: radius.md, paddingHorizontal: 14, height: 50 },
  primary: { height: 48, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center' },
});
