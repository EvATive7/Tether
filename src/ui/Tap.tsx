import type { ReactNode } from 'react';
import { Pressable, type PressableProps, type StyleProp, type ViewStyle } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';

import { haptic } from './haptics';

const APressable = Animated.createAnimatedComponent(Pressable);

type Props = Omit<PressableProps, 'style' | 'children'> & {
  style?: StyleProp<ViewStyle>;
  children?: ReactNode;
  /** 按下时缩放比例，默认 0.97；传 1 关闭缩放 */
  scale?: number;
  /** 按下时显示底色高亮（列表行用） */
  highlight?: boolean;
  haptics?: 'tap' | 'light' | 'medium' | false;
};

/** 统一的按压反馈：弹簧缩放 + 可选高亮 + 可选触感。动画全部在 UI 线程。 */
export function Tap({ style, children, scale = 0.97, highlight, haptics = false, onPressIn, onPressOut, onPress, ...rest }: Props) {
  const p = useSharedValue(0);
  const anim = useAnimatedStyle(() => ({
    transform: [{ scale: 1 - (1 - scale) * Math.max(0, p.get()) }],
    backgroundColor: highlight ? `rgba(128,120,110,${(0.12 * Math.min(1, Math.max(0, p.get()))).toFixed(3)})` : undefined,
  }));
  return (
    <APressable
      {...rest}
      onPressIn={(e) => {
        p.set(withTiming(1, { duration: 90 }));
        onPressIn?.(e);
      }}
      onPressOut={(e) => {
        p.set(withSpring(0, { damping: 18, stiffness: 260 }));
        onPressOut?.(e);
      }}
      onPress={(e) => {
        if (haptics) haptic[haptics]();
        onPress?.(e);
      }}
      android_disableSound
      style={[style, anim]}
      hitSlop={rest.hitSlop ?? 6}
      accessibilityRole={rest.accessibilityRole ?? 'button'}
    >
      {children}
    </APressable>
  );
}
