import { useNavigation } from 'expo-router';
import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { BackHandler, Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { KeyboardController } from 'react-native-keyboard-controller';
import Animated, {
  cancelAnimation,
  interpolate,
  runOnJS,
  useAnimatedReaction,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
} from 'react-native-reanimated';

import { useTheme } from '@/theme';

type Ctx = { open: () => void; close: () => void; isOpen: boolean };
const DrawerCtx = createContext<Ctx>({ open: () => {}, close: () => {}, isOpen: false });
export const useDrawer = () => useContext(DrawerCtx);

const SPRING = { damping: 36, stiffness: 340, mass: 0.9, overshootClamping: true };

/**
 * 侧边栏：主内容跟手平移露出下层的会话列表。
 * 任意位置横向滑动可拉出或推回；打开、关闭动画中途均可随时打断。
 */
export function DrawerShell({ drawer, children }: { drawer: ReactNode; children: ReactNode }) {
  const { c } = useTheme();
  const navigation = useNavigation();
  const { width } = useWindowDimensions();
  const W = Math.min(width * 0.86, 380);
  const p = useSharedValue(0);
  const start = useSharedValue(0);
  const closing = useSharedValue(false);
  // isActive: 抽屉只要离开闭合位置（包含打开动画半途）就允许双向手势打断与遮罩点击关闭
  const [isActive, setActive] = useState(false);

  // 手势/动画回调在 UI 线程，收起键盘要走 runOnJS
  const dismissKb = useCallback(() => KeyboardController.dismiss(), []);

  const open = useCallback(() => {
    closing.set(false);
    KeyboardController.dismiss();
    p.set(withSpring(1, SPRING));
  }, [closing, p]);

  const close = useCallback(() => {
    closing.set(true);
    KeyboardController.dismiss();
    p.set(withSpring(0, SPRING));
  }, [closing, p]);

  const ctx = useMemo<Ctx>(() => ({ open, close, isOpen: isActive }), [open, close, isActive]);

  useAnimatedReaction(
    () => p.get() > 0.02,
    (now, before) => {
      if (now !== before) {
        if (!now) closing.set(false);
        // 侧栏刚离开闭合位置（按钮或手势都一样）：先收键盘，避免弹层被顶到键盘上方
        else runOnJS(dismissKb)();
        runOnJS(setActive)(now);
      }
    },
  );

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      // 只有主页在前台时才由侧边栏接管返回键，避免在设置页等上层页面按返回时被误吞并暗中关掉侧边栏
      if (!navigation.isFocused() || !isActive || closing.get()) return false;
      close();
      return true;
    });
    return () => sub.remove();
  }, [navigation, isActive, closing, close]);

  // 闭合时只响应向右拉；一旦展开或在动画过程中，允许随时向任意方向拖拽打断（包含在对话列表区域从右往左滑）
  const pan = useMemo(
    () =>
      Gesture.Pan()
        .activeOffsetX(isActive ? [-12, 12] : 14)
        .failOffsetY([-12, 12])
        .onStart(() => {
          closing.set(false);
          cancelAnimation(p);
          start.set(p.get());
        })
        .onChange((e) => {
          p.set(Math.min(1, Math.max(0, start.get() + e.translationX / W)));
        })
        .onEnd((e) => {
          const v = e.velocityX;
          const target = v > 500 ? 1 : v < -500 ? 0 : p.get() > 0.5 ? 1 : 0;
          closing.set(target === 0);
          if (target === 0) runOnJS(dismissKb)();
          p.set(withSpring(target, { ...SPRING, velocity: v / W }));
        }),
    [dismissKb, isActive, W, closing, p, start],
  );

  // 避免在主内容容器上做动态 borderRadius + overflow:hidden 离屏裁剪（Android 上会导致滑出掉帧）
  const mainStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: p.get() * W }],
  }));
  const scrimStyle = useAnimatedStyle(() => ({ opacity: p.get() * 0.52 }));
  const drawerStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: (p.get() - 1) * W * 0.08 }],
    opacity: interpolate(p.get(), [0, 0.35, 1], [0.5, 0.9, 1]),
  }));

  return (
    <DrawerCtx.Provider value={ctx}>
      <GestureDetector gesture={pan}>
        <View style={styles.root}>
          {/*
            侧边栏必须自带底色：进出设置页的转场期间，主页背后那一层会短暂变成黑色，
            没有底色的侧边栏就会露出黑底。只在侧边栏展开时铺色，收起时被主内容完全盖住，不增加过度绘制。
          */}
          <Animated.View style={[styles.drawer, { width: W, backgroundColor: isActive ? c.bg : undefined }, drawerStyle]}>
            {drawer}
          </Animated.View>
          <Animated.View style={[styles.main, { backgroundColor: c.bg }, mainStyle]}>
            {isActive ? <View pointerEvents="none" style={[styles.edgeLine, { backgroundColor: c.border }]} /> : null}
            {children}
            <Animated.View
              pointerEvents={isActive ? 'auto' : 'none'}
              style={[StyleSheet.absoluteFill, { backgroundColor: c.scrim }, scrimStyle]}
            >
              <Pressable style={StyleSheet.absoluteFill} onPress={close} />
            </Animated.View>
          </Animated.View>
        </View>
      </GestureDetector>
    </DrawerCtx.Provider>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  drawer: { position: 'absolute', top: 0, bottom: 0, left: 0 },
  main: { flex: 1 },
  edgeLine: { position: 'absolute', left: 0, top: 0, bottom: 0, width: StyleSheet.hairlineWidth, zIndex: 20 },
});
