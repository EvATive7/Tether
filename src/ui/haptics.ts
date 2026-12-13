import { AndroidHaptics, performAndroidHapticsAsync, selectionAsync } from 'expo-haptics';
import { Platform } from 'react-native';

import { useApp } from '@/store/app';

const enabled = () => useApp.getState().settings.haptics;

// Pick a supported constant before calling native code. Only retry a newer effect once.
function feedback(effect: AndroidHaptics, minApi = 1, fallback = effect) {
  return () => {
    if (!enabled()) return;
    if (Platform.OS !== 'android') {
      void selectionAsync().catch(() => {});
      return;
    }
    const type = Platform.Version >= minApi ? effect : fallback;
    void performAndroidHapticsAsync(type).catch(() => {
      if (type !== fallback && enabled()) void performAndroidHapticsAsync(fallback).catch(() => {});
    });
  };
}

export const haptic = {
  selection: feedback(AndroidHaptics.Segment_Tick, 34, AndroidHaptics.Clock_Tick),
  tick: feedback(AndroidHaptics.Segment_Tick, 34, AndroidHaptics.Clock_Tick),
  toggleOn: feedback(AndroidHaptics.Toggle_On, 34, AndroidHaptics.Clock_Tick),
  toggleOff: feedback(AndroidHaptics.Toggle_Off, 34, AndroidHaptics.Clock_Tick),
  send: feedback(AndroidHaptics.Confirm, 30, AndroidHaptics.Context_Click),
  confirm: feedback(AndroidHaptics.Confirm, 30, AndroidHaptics.Context_Click),
  reject: feedback(AndroidHaptics.Reject, 30, AndroidHaptics.Context_Click),
  longPress: feedback(AndroidHaptics.Long_Press),
};
