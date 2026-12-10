import { type ReactNode, useCallback, useEffect, useId, useLayoutEffect, useState } from 'react';
import { BackHandler, Pressable, StyleSheet, Text, View } from 'react-native';
import { Gesture, GestureDetector, ScrollView } from 'react-native-gesture-handler';
import { KeyboardAvoidingView, KeyboardController } from 'react-native-keyboard-controller';
import Animated, {
  cancelAnimation,
  Easing,
  Extrapolation,
  interpolate,
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { create } from 'zustand';

import { radius, spring, type, useTheme } from '@/theme';

type Props = {
  visible: boolean;
  onClose: () => void;
  title?: string;
  children: ReactNode;
};

type PortalEntry = {
  id: string;
  visible: boolean;
  onClose: () => void;
  node: ReactNode;
};

const useSheetStore = create<{ entries: PortalEntry[] }>(() => ({ entries: [] }));

function upsertEntry(entry: PortalEntry) {
  useSheetStore.setState((s) => {
    const idx = s.entries.findIndex((e) => e.id === entry.id);
    if (idx < 0) return { entries: [...s.entries, entry] };
    const next = s.entries.slice();
    next[idx] = entry;
    return { entries: next };
  });
}

function removeEntry(id: string) {
  useSheetStore.setState((s) => {
    if (!s.entries.some((e) => e.id === id)) return s;
    return { entries: s.entries.filter((e) => e.id !== id) };
  });
}

/**
 * 底部弹层容器：挂在根布局中，避免 Android 原生 Modal 在关闭动画期间吞掉返回键或挡住顶部 Toast。
 */
export function SheetHost() {
  const entries = useSheetStore((s) => s.entries);

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      for (let i = entries.length - 1; i >= 0; i--) {
        if (entries[i].visible) {
          KeyboardController.dismiss();
          entries[i].onClose();
          return true;
        }
      }
      return false;
    });
    return () => sub.remove();
  }, [entries]);

  if (entries.length === 0) return null;
  return (
    <View style={[StyleSheet.absoluteFill, { zIndex: 60 }]} pointerEvents="box-none">
      {entries.map((e) => (
        <View key={e.id} style={StyleSheet.absoluteFill} pointerEvents="box-none">
          {e.node}
        </View>
      ))}
    </View>
  );
}

/**
 * 底部弹层：平滑滑入、跟手下拉关闭、遮罩渐变。
 * 打开/关闭过程随时可用返回键、点遮罩或下拉手势打断；关闭开始时立即放行下方交互。
 */
export function Sheet({ visible, onClose, title, children }: Props) {
  const id = useId();
  const [mounted, setMounted] = useState(visible);

  if (visible && !mounted) setMounted(true);

  const handleUnmounted = useCallback(() => {
    setMounted(false);
  }, []);

  useLayoutEffect(() => {
    if (!mounted) {
      removeEntry(id);
      return;
    }
    upsertEntry({
      id,
      visible,
      onClose,
      node: (
        <SheetOverlay visible={visible} onClose={onClose} title={title} onUnmounted={handleUnmounted}>
          {children}
        </SheetOverlay>
      ),
    });
  }, [id, mounted, visible, title, onClose, handleUnmounted, children]);

  useEffect(() => () => removeEntry(id), [id]);

  return null;
}

function SheetOverlay({
  visible,
  onClose,
  title,
  onUnmounted,
  children,
}: Props & { onUnmounted: () => void }) {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const [overflow, setOverflow] = useState(false);
  const [viewportH, setViewportH] = useState(0);
  const [contentH, setContentH] = useState(0);
  const height = useSharedValue(0);
  const y = useSharedValue(2000);

  const nextOverflow = viewportH > 0 && contentH > viewportH + 1;
  if (nextOverflow !== overflow) setOverflow(nextOverflow);

  const dismiss = useCallback(() => {
    KeyboardController.dismiss();
    onClose();
  }, [onClose]);

  useEffect(() => {
    if (visible) {
      if (height.get() > 0) {
        cancelAnimation(y);
        y.set(withTiming(0, { duration: 220, easing: Easing.out(Easing.cubic) }));
      }
    } else {
      cancelAnimation(y);
      const h = height.get() || 600;
      const cur = Math.max(0, y.get());
      const dur = height.get() > 0 ? Math.max(80, Math.round((1 - Math.min(1, cur / h)) * 170)) : 150;
      y.set(
        withTiming(h, { duration: dur, easing: Easing.out(Easing.cubic) }, (fin) => {
          if (fin) runOnJS(onUnmounted)();
        }),
      );
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  const makePan = (enabled: boolean) =>
    Gesture.Pan()
      .enabled(enabled && visible)
      .activeOffsetY([-6, 6])
      .onStart(() => {
        cancelAnimation(y);
      })
      .onChange((e) => {
        const next = y.get() + e.changeY;
        y.set(next < 0 ? next * 0.12 : next);
      })
      .onEnd((e) => {
        const h = height.get();
        if ((h > 0 && y.get() > h * 0.25) || e.velocityY > 650) {
          runOnJS(dismiss)();
        } else {
          y.set(withSpring(0, spring.sheet));
        }
      });
  const sheetPan = makePan(!overflow);
  const handlePan = makePan(overflow);

  const sheetStyle = useAnimatedStyle(() => ({ transform: [{ translateY: Math.max(y.get(), -16) }] }));
  const scrimStyle = useAnimatedStyle(() => ({
    opacity: height.get() ? interpolate(y.get(), [0, height.get()], [1, 0], Extrapolation.CLAMP) : 0,
  }));

  return (
    <View style={StyleSheet.absoluteFill} pointerEvents={visible ? 'auto' : 'none'}>
      <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: c.sheetScrim }, scrimStyle]}>
        <Pressable style={StyleSheet.absoluteFill} onPress={dismiss} accessibilityLabel="关闭" />
      </Animated.View>
      <KeyboardAvoidingView behavior="padding" style={styles.kav} pointerEvents="box-none">
        <GestureDetector gesture={sheetPan}>
          <Animated.View
            onLayout={(e) => {
              const h = e.nativeEvent.layout.height;
              const first = height.get() === 0;
              height.set(h);
              if (first && visible) {
                y.set(h);
                y.set(withTiming(0, { duration: 220, easing: Easing.out(Easing.cubic) }));
              }
            }}
            style={[styles.sheet, { backgroundColor: c.surface, paddingBottom: insets.bottom + 12 }, sheetStyle]}
          >
            <GestureDetector gesture={handlePan}>
              <View>
                <View style={styles.handleWrap}>
                  <View style={[styles.handle, { backgroundColor: c.borderStrong }]} />
                </View>
                {title ? (
                  <Text numberOfLines={1} style={[styles.title, { color: c.text }]}>
                    {title}
                  </Text>
                ) : null}
              </View>
            </GestureDetector>
            <ScrollView
              style={styles.body}
              scrollEnabled={overflow}
              showsVerticalScrollIndicator={overflow}
              keyboardShouldPersistTaps="handled"
              overScrollMode="never"
              onLayout={(e) => setViewportH(e.nativeEvent.layout.height)}
              onContentSizeChange={(_, h) => setContentH(h)}
            >
              {children}
            </ScrollView>
          </Animated.View>
        </GestureDetector>
      </KeyboardAvoidingView>
    </View>
  );
}

export function SheetSection({ label, children }: { label?: string; children: ReactNode }) {
  const { c } = useTheme();
  return (
    <View style={styles.section}>
      {label ? <Text style={[styles.sectionLabel, { color: c.textTertiary }]}>{label}</Text> : null}
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  kav: { flex: 1, justifyContent: 'flex-end' },
  sheet: {
    borderTopLeftRadius: radius.xl + 6,
    borderTopRightRadius: radius.xl + 6,
    paddingHorizontal: 16,
    maxHeight: '88%',
  },
  body: { flexGrow: 0, flexShrink: 1 },
  handleWrap: { alignItems: 'center', paddingTop: 8, paddingBottom: 6 },
  handle: { width: 36, height: 4.5, borderRadius: 3 },
  title: { ...type.title, fontWeight: '600', textAlign: 'center', marginTop: 2, marginBottom: 10, paddingHorizontal: 24 },
  section: { marginTop: 8 },
  sectionLabel: { ...type.caption, marginLeft: 4, marginBottom: 6, marginTop: 4 },
});
