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

type Ctx = { open: () => void; close: () => void };
const DrawerCtx = createContext<Ctx>({ open: () => {}, close: () => {} });
export const useDrawer = () => useContext(DrawerCtx);

const SPRING = { damping: 36, stiffness: 320, mass: 0.9, overshootClamping: true };

/**
 * 侧边栏：主内容跟手平移露出下层的会话列表。
 * 任意位置横向滑动可拉出或推回；打开、关闭动画中途均可随时打断。
 */
export function DrawerShell({ drawer, children }: { drawer: ReactNode; children: ReactNode }) {
  const { c } = useTheme();
  const { width } = useWindowDimensions();
  const W = Math.min(width * 0.86, 380);
  const p = useSharedValue(0);
  const start = useSharedValue(0);
  const closing = useSharedValue(false);
  // isActive: 抽屉只要离开闭合位置（包含打开动画半途）就允许双向手势打断与遮罩点击关闭
  const [isActive, setActive] = useState(false);

  const open = useCallback(() => {
    closing.set(false);
    KeyboardController.dismiss();
    p.set(withSpring(1, SPRING));
  }, [closing, p]);

  const close = useCallback(() => {
    closing.set(true);
    p.set(withSpring(0, SPRING));
  }, [closing, p]);

  const ctx = useMemo<Ctx>(() => ({ open, close }), [open, close]);

  useAnimatedReaction(
    () => p.get() > 0.02,
    (now, before) => {
      if (now !== before) {
        if (!now) closing.set(false);
        runOnJS(setActive)(now);
      }
    },
  );

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (!isActive || closing.get()) return false;
      close();
      return true;
    });
    return () => sub.remove();
  }, [isActive, closing, close]);

  // 闭合时只响应向右拉；一旦展开或在动画过程中，允许随时向任意方向拖拽打断（包含在对话列表区域从右往左滑）
  const pan = Gesture.Pan()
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
      p.set(withSpring(target, { ...SPRING, velocity: v / W }));
    });

  const mainStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: p.get() * W }],
    borderRadius: interpolate(p.get(), [0, 1], [0, 22]),
  }));
  const scrimStyle = useAnimatedStyle(() => ({ opacity: p.get() * 0.6 }));
  const drawerStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: (p.get() - 1) * W * 0.1 }],
    opacity: interpolate(p.get(), [0, 0.4, 1], [0.4, 0.85, 1]),
  }));

  return (
    <DrawerCtx.Provider value={ctx}>
      <GestureDetector gesture={pan}>
        <View style={[styles.root, { backgroundColor: c.bg }]}>
          <Animated.View style={[styles.drawer, { width: W }, drawerStyle]}>{drawer}</Animated.View>
          <Animated.View style={[styles.main, { backgroundColor: c.bg, shadowColor: '#000' }, mainStyle]}>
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
  main: {
    flex: 1,
    overflow: 'hidden',
    elevation: 12,
    shadowOpacity: 0.12,
    shadowRadius: 20,
  },
});
