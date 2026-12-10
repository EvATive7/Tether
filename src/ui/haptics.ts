import * as Haptics from 'expo-haptics';
import { Platform } from 'react-native';

import { useApp } from '@/store/app';

const on = () => useApp.getState().settings.haptics;

/**
 * Android 原生 `performHapticFeedback` 走系统预设短促马达波形，
 * 避免 `Vibrator.createWaveform` 在线性马达上产生 50ms 粗重嗡震或双震。
 */
function android(type: Haptics.AndroidHaptics, fallback?: Haptics.AndroidHaptics) {
  if (!on()) return;
  if (Platform.OS !== 'android') {
    Haptics.selectionAsync().catch(() => {});
    return;
  }
  Haptics.performAndroidHapticsAsync(type).catch(() => {
    if (fallback) Haptics.performAndroidHapticsAsync(fallback).catch(() => {});
  });
}

export const haptic = {
  /** 极轻微短促的点击/切换反馈 */
  tap: () => android(Haptics.AndroidHaptics.Clock_Tick),
  /** 轻快明确的操作确认（发送、复制、允许、保存） */
  light: () => android(Haptics.AndroidHaptics.Context_Click),
  /** 中性短促操作，保持短促不拖沓 */
  medium: () => android(Haptics.AndroidHaptics.Keyboard_Tap),
  /** 配对等重要完成反馈（API < 30 降级为短促确认） */
  success: () => android(Haptics.AndroidHaptics.Confirm, Haptics.AndroidHaptics.Context_Click),
  /** 权限等需要注意的提示，轻点不过度惊扰 */
  warn: () => android(Haptics.AndroidHaptics.Context_Click),
  /** 长按触发 */
  longPress: () => android(Haptics.AndroidHaptics.Long_Press),
};
