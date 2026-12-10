import { type ReactNode, useEffect, useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { Gesture, GestureDetector, GestureHandlerRootView, ScrollView } from 'react-native-gesture-handler';
import { KeyboardAvoidingView } from 'react-native-keyboard-controller';
import Animated, {
  Extrapolation,
  interpolate,
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { radius, spring, type, useTheme } from '@/theme';

type Props = {
  visible: boolean;
  onClose: () => void;
  title?: string;
  children: ReactNode;
};

/**
 * 底部弹层：弹簧滑入、跟手下拉关闭（按位移或速度判断）、遮罩随位移渐变。
 * 内容超过最大高度时可滚动，此时只有顶部把手区域能下拉关闭。
 */
export function Sheet({ visible, onClose, title, children }: Props) {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const [mounted, setMounted] = useState(visible);
  const [overflow, setOverflow] = useState(false);
  const [viewportH, setViewportH] = useState(0);
  const [contentH, setContentH] = useState(0);
  const height = useSharedValue(0);
  const y = useSharedValue(2000);

  const unmount = () => {
    height.set(0);
    setViewportH(0);
    setContentH(0);
    setOverflow(false);
    setMounted(false);
  };

  // 打开时立即挂载（渲染期调整状态，避免多一轮 effect）
  if (visible && !mounted) setMounted(true);

  const nextOverflow = viewportH > 0 && contentH > viewportH + 1;
  if (nextOverflow !== overflow) setOverflow(nextOverflow);

  useEffect(() => {
    if (!mounted) return;
    if (visible) {
      // 关闭动画进行中又被打开：弹回原位（首次打开由 onLayout 负责滑入）
      if (height.get() > 0) y.set(withSpring(0, spring.sheet));
    } else {
      y.set(
        withTiming(height.get() || 800, { duration: 200 }, (fin) => {
          if (fin) runOnJS(unmount)();
        }),
      );
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  const makePan = (enabled: boolean) =>
    Gesture.Pan()
      .enabled(enabled)
      .activeOffsetY([-8, 8])
      .onChange((e) => {
        const next = y.get() + e.changeY;
        y.set(next < 0 ? next * 0.25 : next);
      })
      .onEnd((e) => {
        if (y.get() > height.get() * 0.32 || e.velocityY > 900) {
          y.set(withTiming(height.get(), { duration: 180 }));
          runOnJS(onClose)();
        } else {
          y.set(withSpring(0, spring.sheet));
        }
      });
  const sheetPan = makePan(!overflow);
  const handlePan = makePan(overflow);

  const sheetStyle = useAnimatedStyle(() => ({ transform: [{ translateY: Math.max(y.get(), -24) }] }));
  const scrimStyle = useAnimatedStyle(() => ({
    opacity: height.get() ? interpolate(y.get(), [0, height.get()], [1, 0], Extrapolation.CLAMP) : 0,
  }));

  if (!mounted) return null;

  return (
    <Modal transparent visible animationType="none" statusBarTranslucent navigationBarTranslucent onRequestClose={onClose}>
      <GestureHandlerRootView style={StyleSheet.absoluteFill}>
        <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: c.sheetScrim }, scrimStyle]}>
          <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="关闭" />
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
                  y.set(withSpring(0, spring.sheet));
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
      </GestureHandlerRootView>
    </Modal>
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
