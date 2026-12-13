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
 * Slide the main content with the gesture to reveal conversations underneath.
 * Swipe anywhere in either direction to interrupt opening or closing.
 */
export function DrawerShell({ drawer, children }: { drawer: ReactNode; children: ReactNode }) {
  const { c } = useTheme();
  const navigation = useNavigation();
  const { width } = useWindowDimensions();
  const W = Math.min(width * 0.86, 380);
  const p = useSharedValue(0);
  const start = useSharedValue(0);
  const closing = useSharedValue(false);
  // Allow swipes and backdrop taps as soon as the drawer leaves its closed position.
  const [isActive, setActive] = useState(false);

  // Gesture callbacks run on the UI thread. Dismiss the keyboard via runOnJS.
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
        // Dismiss the keyboard as soon as opening starts to keep sheets from being pushed up.
        else runOnJS(dismissKb)();
        runOnJS(setActive)(now);
      }
    },
  );

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      // Handle back only on the focused home screen so the drawer never consumes back on settings.
      if (!navigation.isFocused() || !isActive || closing.get()) return false;
      close();
      return true;
    });
    return () => sub.remove();
  }, [navigation, isActive, closing, close]);

  // When closed, require a rightward drag. Otherwise allow interruption in either direction anywhere.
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

  // Avoid dynamic border radius and offscreen clipping on Android to prevent dropped frames.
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
            The drawer needs a background because the layer behind home briefly turns black during settings transitions.
            Paint only when revealed to avoid overdraw while covered by the main content.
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
