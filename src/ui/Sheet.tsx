import ChevronLeft from 'lucide-react-native/icons/chevron-left';
import { type ReactNode, useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { BackHandler, Pressable, StyleSheet, Text, View } from 'react-native';
import { Gesture, GestureDetector, ScrollView } from 'react-native-gesture-handler';
import { KeyboardAvoidingView, KeyboardController } from 'react-native-keyboard-controller';
import Animated, {
  cancelAnimation,
  Easing,
  Extrapolation,
  interpolate,
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { create } from 'zustand';
import { useTranslation } from 'react-i18next';

import { radius, spring, type, useTheme } from '@/theme';
import { Tap } from './Tap';

type Props = {
  visible: boolean;
  onClose: () => void;
  title?: string;
  onBack?: () => void;
  /** Disable content drag dismissal around independent scroll regions to avoid gesture conflicts. */
  disableBodyPan?: boolean;
  children: ReactNode;
};

type PortalEntry = {
  id: string;
  visible: boolean;
  onClose: () => void;
  node: ReactNode;
};

const useSheetStore = create<{ entries: PortalEntry[] }>(() => ({ entries: [] }));

export function hasVisibleSheet(): boolean {
  return useSheetStore.getState().entries.some((entry) => entry.visible);
}

function upsertEntry(entry: PortalEntry) {
  useSheetStore.setState((s) => {
    const idx = s.entries.findIndex((e) => e.id === entry.id);
    if (idx < 0) return { entries: [...s.entries, entry] };
    const next = s.entries.slice();
    next[idx] = entry;
    return { entries: next };
  });
}

function removeEntry(id: string) {
  useSheetStore.setState((s) => {
    if (!s.entries.some((e) => e.id === id)) return s;
    return { entries: s.entries.filter((e) => e.id !== id) };
  });
}

/**
 * Host sheets at the root to prevent Android Modal from consuming back during dismissal or obscuring toasts.
 */
export function SheetHost() {
  const entries = useSheetStore((s) => s.entries);

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      for (let i = entries.length - 1; i >= 0; i--) {
        if (entries[i].visible) {
          KeyboardController.dismiss();
          entries[i].onClose();
          return true;
        }
      }
      return false;
    });
    return () => sub.remove();
  }, [entries]);

  if (entries.length === 0) return null;
  return (
    <View style={[StyleSheet.absoluteFill, { zIndex: 60 }]} pointerEvents="box-none">
      {entries.map((e) => (
        <View key={e.id} style={StyleSheet.absoluteFill} pointerEvents="box-none">
          {e.node}
        </View>
      ))}
    </View>
  );
}

export type SheetPortalProps = {
  visible: boolean;
  onClose: () => void;
  children: (mounted: boolean, onUnmounted: () => void) => ReactNode;
};

/** Share the top-level SheetHost and back handling with custom multi-page sheets. */
export function SheetPortal({ visible, onClose, children }: SheetPortalProps) {
  const id = useId();
  const [mounted, setMounted] = useState(visible);

  if (visible && !mounted) setMounted(true);

  const handleUnmounted = useCallback(() => {
    setMounted(false);
  }, []);

  const content = mounted ? children(mounted, handleUnmounted) : null;

  useLayoutEffect(() => {
    if (!mounted) {
      removeEntry(id);
      return;
    }
    upsertEntry({ id, visible, onClose, node: content });
  }, [id, mounted, visible, onClose, content]);

  useEffect(() => () => removeEntry(id), [id]);

  return null;
}

/**
 * Slide sheets up, drag down to dismiss and fade the backdrop.
 * Back, backdrop taps and drags can interrupt transitions. Release underlying interactions on dismissal start.
 */
export function Sheet({ visible, onClose, title, onBack, disableBodyPan, children }: Props) {
  const id = useId();
  const [mounted, setMounted] = useState(visible);

  if (visible && !mounted) setMounted(true);

  const handleUnmounted = useCallback(() => {
    setMounted(false);
  }, []);

  useLayoutEffect(() => {
    if (!mounted) {
      removeEntry(id);
      return;
    }
    upsertEntry({
      id,
      visible,
      onClose,
      node: (
        <SheetOverlay
          visible={visible}
          onClose={onClose}
          title={title}
          onBack={onBack}
          disableBodyPan={disableBodyPan}
          onUnmounted={handleUnmounted}
        >
          {children}
        </SheetOverlay>
      ),
    });
  }, [id, mounted, visible, title, onBack, disableBodyPan, onClose, handleUnmounted, children]);

  useEffect(() => () => removeEntry(id), [id]);

  return null;
}

function SheetOverlay({
  visible,
  onClose,
  title,
  onBack,
  disableBodyPan,
  onUnmounted,
  children,
}: Props & { onUnmounted: () => void }) {
  const { t } = useTranslation();
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const [overflow, setOverflow] = useState(false);
  const viewportH = useRef(0);
  const contentH = useRef(0);
  const height = useSharedValue(0);
  const y = useSharedValue(2000);

  const updateOverflow = useCallback(() => {
    const next = viewportH.current > 0 && contentH.current > viewportH.current + 1;
    setOverflow((prev) => (prev === next ? prev : next));
  }, []);

  const dismiss = useCallback(() => {
    KeyboardController.dismiss();
    onClose();
  }, [onClose]);

  useEffect(() => {
    if (visible) {
      if (height.get() > 0) {
        cancelAnimation(y);
        y.set(withTiming(0, { duration: 220, easing: Easing.out(Easing.cubic) }));
      }
    } else {
      cancelAnimation(y);
      const h = height.get() || 600;
      const cur = Math.max(0, y.get());
      const dur = height.get() > 0 ? Math.max(80, Math.round((1 - Math.min(1, cur / h)) * 170)) : 150;
      y.set(
        withTiming(h, { duration: dur, easing: Easing.out(Easing.cubic) }, (fin) => {
          if (fin) runOnJS(onUnmounted)();
        }),
      );
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  const buildPan = useCallback(
    (enabled: boolean) =>
      Gesture.Pan()
        .enabled(enabled && visible)
        .activeOffsetY([-6, 6])
        .onStart(() => {
          cancelAnimation(y);
        })
        .onChange((e) => {
          const next = y.get() + e.changeY;
          y.set(next < 0 ? next * 0.12 : next);
        })
        .onEnd((e) => {
          const h = height.get();
          if ((h > 0 && y.get() > h * 0.25) || e.velocityY > 650) {
            runOnJS(dismiss)();
          } else {
            y.set(withSpring(0, spring.sheet));
          }
        }),
    [visible, y, height, dismiss],
  );
  const bodyPanEnabled = !overflow && !disableBodyPan;
  const sheetPan = useMemo(() => buildPan(bodyPanEnabled), [buildPan, bodyPanEnabled]);
  const handlePan = useMemo(() => buildPan(!bodyPanEnabled), [buildPan, bodyPanEnabled]);

  const sheetStyle = useAnimatedStyle(() => ({ transform: [{ translateY: Math.max(y.get(), -16) }] }));
  const scrimStyle = useAnimatedStyle(() => ({
    opacity: height.get() ? interpolate(y.get(), [0, height.get()], [1, 0], Extrapolation.CLAMP) : 0,
  }));

  return (
    <View style={StyleSheet.absoluteFill} pointerEvents={visible ? 'auto' : 'none'}>
      <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: c.sheetScrim }, scrimStyle]}>
        <Pressable style={StyleSheet.absoluteFill} onPress={dismiss} accessibilityLabel={t('sheet.close')} />
      </Animated.View>
      <KeyboardAvoidingView behavior="padding" style={styles.kav} pointerEvents="box-none">
        <GestureDetector gesture={sheetPan}>
          <Animated.View
            onLayout={(e) => {
              const h = e.nativeEvent.layout.height;
              const first = height.get() === 0;
              height.set(h);
              if (first && visible) {
                y.set(h);
                y.set(withTiming(0, { duration: 220, easing: Easing.out(Easing.cubic) }));
              }
            }}
            style={[styles.sheet, { backgroundColor: c.surface }, sheetStyle]}
          >
            <GestureDetector gesture={handlePan}>
              <View style={styles.header}>
                <View style={styles.handleWrap}>
                  <View style={[styles.handle, { backgroundColor: c.borderStrong }]} />
                </View>
                {title || onBack ? (
                  <View style={styles.titleRow}>
                    {onBack ? (
                      <View style={styles.backWrap}>
                        <Tap onPress={onBack} style={styles.backBtn} accessibilityLabel={t('sheet.backToPrevious')}>
                          <ChevronLeft size={20} color={c.text} strokeWidth={2} />
                        </Tap>
                      </View>
                    ) : null}
                    {title ? (
                      <Text numberOfLines={1} style={[styles.title, { color: c.text }]}>
                        {title}
                      </Text>
                    ) : null}
                  </View>
                ) : null}
              </View>
            </GestureDetector>
            <ScrollView
              style={styles.body}
              contentContainerStyle={[styles.bodyContent, { paddingBottom: insets.bottom + 12 }]}
              scrollEnabled={overflow}
              showsVerticalScrollIndicator={overflow}
              keyboardShouldPersistTaps="handled"
              overScrollMode="never"
              nestedScrollEnabled
              onLayout={(e) => {
                viewportH.current = e.nativeEvent.layout.height;
                updateOverflow();
              }}
              onContentSizeChange={(_, h) => {
                contentH.current = h;
                updateOverflow();
              }}
            >
              {children}
            </ScrollView>
          </Animated.View>
        </GestureDetector>
      </KeyboardAvoidingView>
    </View>
  );
}

export function SheetSection({ label, children }: { label?: string; children: ReactNode }) {
  const { c } = useTheme();
  return (
    <View style={styles.section}>
      {label ? <Text style={[styles.sectionLabel, { color: c.textTertiary }]}>{label}</Text> : null}
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  kav: { flex: 1, justifyContent: 'flex-end' },
  sheet: {
    borderTopLeftRadius: radius.xl + 6,
    borderTopRightRadius: radius.xl + 6,
    maxHeight: '88%',
    overflow: 'hidden',
  },
  header: { paddingHorizontal: 16 },
  body: { flexGrow: 0, flexShrink: 1 },
  bodyContent: { paddingHorizontal: 16 },
  handleWrap: { alignItems: 'center', paddingTop: 8, paddingBottom: 6 },
  handle: { width: 36, height: 4.5, borderRadius: 3 },
  titleRow: { justifyContent: 'center', minHeight: 32, marginTop: 2, marginBottom: 10 },
  backWrap: { position: 'absolute', left: -6, zIndex: 1 },
  backBtn: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center' },
  title: { ...type.title, fontWeight: '600', textAlign: 'center', paddingHorizontal: 36 },
  section: { marginTop: 8 },
  sectionLabel: { ...type.caption, marginLeft: 4, marginBottom: 6, marginTop: 4 },
});
