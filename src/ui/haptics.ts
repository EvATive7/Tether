import * as Haptics from 'expo-haptics';

import { useApp } from '@/store/app';

const on = () => useApp.getState().settings.haptics;

export const haptic = {
  tap: () => on() && Haptics.selectionAsync().catch(() => {}),
  light: () => on() && Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {}),
  medium: () => on() && Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {}),
  success: () => on() && Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {}),
  warn: () => on() && Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {}),
};
