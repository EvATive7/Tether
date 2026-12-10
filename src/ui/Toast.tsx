import { useEffect } from 'react';
import { StyleSheet, Text } from 'react-native';
import Animated, { Easing, FadeInUp, FadeOutUp } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { create } from 'zustand';

import { radius, type, useTheme } from '@/theme';
import { Tap } from './Tap';

type ToastState = {
  toast: { id: number; text: string; action?: { label: string; run: () => void } } | null;
  show: (text: string, action?: { label: string; run: () => void }) => void;
  hide: () => void;
};

let n = 0;
export const useToast = create<ToastState>((set) => ({
  toast: null,
  show: (text, action) => set({ toast: { id: ++n, text, action } }),
  hide: () => set({ toast: null }),
}));

export const toast = (text: string, action?: { label: string; run: () => void }) => useToast.getState().show(text, action);

export function ToastHost() {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const t = useToast((s) => s.toast);
  const hide = useToast((s) => s.hide);

  useEffect(() => {
    if (!t) return;
    const h = setTimeout(hide, t.action ? 4000 : 1800);
    return () => clearTimeout(h);
  }, [t, hide]);

  if (!t) return null;
  return (
    <Animated.View
      key={t.id}
      entering={FadeInUp.duration(180).easing(Easing.out(Easing.cubic))}
      exiting={FadeOutUp.duration(140)}
      style={[styles.wrap, { top: insets.top + 8 }]}
      pointerEvents="box-none"
    >
      <Animated.View style={[styles.toast, { backgroundColor: c.ink }]}>
        <Text style={[styles.text, { color: c.onInk, flexShrink: 1 }]}>{t.text}</Text>
        {t.action ? (
          <Tap
            onPress={() => {
              t.action!.run();
              hide();
            }}
            haptics="tap"
          >
            <Text style={[styles.action, { color: c.onInk, fontWeight: '600' }]}>{t.action.label}</Text>
          </Tap>
        ) : null}
      </Animated.View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', left: 16, right: 16, alignItems: 'center', zIndex: 100 },
  toast: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
    paddingHorizontal: 18,
    paddingVertical: 11,
    borderRadius: radius.pill,
    elevation: 6,
  },
  text: { ...type.bodySmall },
  action: { ...type.bodySmall, textDecorationLine: 'underline' },
});
