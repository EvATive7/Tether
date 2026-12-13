import type { ReactNode } from 'react';
import { Pressable, type PressableProps, StyleSheet, type StyleProp, type ViewStyle } from 'react-native';
import Animated, { Easing, type SharedValue, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';

import { haptic } from './haptics';

const APressable = Animated.createAnimatedComponent(Pressable);

type Props = Omit<PressableProps, 'style' | 'children'> & {
  style?: StyleProp<ViewStyle>;
  children?: ReactNode;
  /** 按下时缩放比例，默认 0.97；传 1 关闭缩放 */
  scale?: number;
  /** 按下时显示底色高亮（列表行用） */
  highlight?: boolean;
  haptics?: 'selection' | 'send' | 'confirm' | 'reject' | false;
};

function extractBorderRadius(style: StyleProp<ViewStyle>): number | undefined {
  if (!style) return undefined;
  if (Array.isArray(style)) {
    for (let i = style.length - 1; i >= 0; i--) {
      const r = extractBorderRadius(style[i]);
      if (r !== undefined) return r;
    }
    return undefined;
  }
  if (typeof style === 'object' && 'borderRadius' in style && typeof style.borderRadius === 'number') {
    return style.borderRadius;
  }
  return undefined;
}

/**
 * 统一的按压反馈：弹簧缩放 + 可选高亮 + 可选触感。动画全部在 UI 线程。
 * 高亮用一层叠加视图的透明度实现，不动画 backgroundColor——否则会盖掉调用方自己的底色。
 */
export function Tap({ style, children, scale = 0.97, highlight, haptics = false, onPressIn, onPressOut, onPress, disabled, ...rest }: Props) {
  const p = useSharedValue(0);
  const anim = useAnimatedStyle(() => {
    if (scale === 1) return {};
    return { transform: [{ scale: 1 - (1 - scale) * Math.max(0, p.get()) }] };
  });
  const radius = highlight ? extractBorderRadius(style) : undefined;
  return (
    <APressable
      {...rest}
      disabled={disabled}
      onPressIn={(e) => {
        if (!disabled && (scale !== 1 || highlight)) p.set(withTiming(1, { duration: 90 }));
        onPressIn?.(e);
      }}
      onPressOut={(e) => {
        if (scale !== 1 || highlight) p.set(withTiming(0, { duration: 120, easing: Easing.out(Easing.cubic) }));
        onPressOut?.(e);
      }}
      onPress={
        onPress
          ? (e) => {
              if (haptics) haptic[haptics]();
              onPress(e);
            }
          : undefined
      }
      android_disableSound
      style={[style, scale === 1 ? undefined : anim]}
      hitSlop={rest.hitSlop ?? 6}
      accessibilityRole={rest.accessibilityRole ?? 'button'}
    >
      {highlight ? <HighlightOverlay p={p} radius={radius} /> : null}
      {children}
    </APressable>
  );
}

function HighlightOverlay({ p, radius }: { p: SharedValue<number>; radius: number | undefined }) {
  const style = useAnimatedStyle(() => ({
    opacity: Math.min(1, Math.max(0, p.get())),
  }));
  return <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.overlay, { borderRadius: radius }, style]} />;
}

const styles = StyleSheet.create({
  overlay: { backgroundColor: 'rgba(128,120,110,0.14)' },
});
