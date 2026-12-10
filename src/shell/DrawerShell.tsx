import { createContext, type ReactNode, useContext, useEffect, useMemo, useState } from 'react';
import { BackHandler, Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { KeyboardController } from 'react-native-keyboard-controller';
import Animated, {
  interpolate,
  runOnJS,
  useAnimatedReaction,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
} from 'react-native-reanimated';

import { useTheme } from '@/theme';
import { haptic } from '@/ui/haptics';

type Ctx = { open: () => void; close: () => void };
const DrawerCtx = createContext<Ctx>({ open: () => {}, close: () => {} });
export const useDrawer = () => useContext(DrawerCtx);

const SPRING = { damping: 30, stiffness: 280, mass: 0.9, overshootClamping: true };

/**
 * 侧边栏：主内容跟手平移露出下层的会话列表。
 * 任意位置横向滑动都能拉开；松手按位移与速度判断开合。
 */
export function DrawerShell({ drawer, children }: { drawer: ReactNode; children: ReactNode }) {
  const { c } = useTheme();
  const { width } = useWindowDimensions();
  const W = Math.min(width * 0.86, 380);
  const p = useSharedValue(0);
  const start = useSharedValue(0);
  const [isOpen, setOpen] = useState(false);

  const ctx = useMemo<Ctx>(
    () => ({
      open: () => {
        KeyboardController.dismiss();
        p.set(withSpring(1, SPRING));
      },
      close: () => {
        p.set(withSpring(0, SPRING));
      },
    }),
    [p],
  );

  useAnimatedReaction(
    () => p.get() > 0.5,
    (now, before) => {
      if (before !== null && now !== before) {
        runOnJS(setOpen)(now);
      }
    },
  );

  useEffect(() => {
    if (isOpen) {
      haptic.tap();
      KeyboardController.dismiss();
    }
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (!isOpen) return false;
      ctx.close();
      return true;
    });
    return () => sub.remove();
  }, [isOpen, ctx]);

  // 关着时只响应向右拉、开着时只响应向左推，避免反方向的横滑抢走代码块等横向滚动
  const pan = Gesture.Pan()
    .activeOffsetX(isOpen ? -14 : 14)
    .failOffsetY([-12, 12])
    .onStart(() => {
      start.set(p.get());
    })
    .onChange((e) => {
      p.set(Math.min(1, Math.max(0, start.get() + e.translationX / W)));
    })
    .onEnd((e) => {
      const v = e.velocityX;
      const target = v > 600 ? 1 : v < -600 ? 0 : p.get() > 0.5 ? 1 : 0;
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
      <View style={[styles.root, { backgroundColor: c.bg }]}>
        <Animated.View style={[styles.drawer, { width: W }, drawerStyle]}>{drawer}</Animated.View>
        <GestureDetector gesture={pan}>
          <Animated.View style={[styles.main, { backgroundColor: c.bg, shadowColor: '#000' }, mainStyle]}>
            {children}
            <Animated.View
              pointerEvents={isOpen ? 'auto' : 'none'}
              style={[StyleSheet.absoluteFill, { backgroundColor: c.scrim }, scrimStyle]}
            >
              <Pressable style={StyleSheet.absoluteFill} onPress={ctx.close} />
            </Animated.View>
          </Animated.View>
        </GestureDetector>
      </View>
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
