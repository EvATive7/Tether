import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { type LayoutChangeEvent, Pressable, StyleSheet, Text, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  cancelAnimation,
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';

import { spring, useTheme } from '@/theme';
import type { Option } from '@/types';
import { haptic } from '@/ui/haptics';

type Props = {
  options: Option[];
  value: string;
  onChange: (id: string) => void;
};

const PAD_X = 26;
const THUMB_SIZE = 22;
const HALO_SIZE = 36;
const TRACK_H = 6;
const RAIL_INSET = PAD_X - TRACK_H / 2;

function clamp(v: number, min: number, max: number): number {
  'worklet';
  return Math.min(max, Math.max(min, v));
}

/**
 * Smooth stepped slider with haptic ticks, spring snapping and aligned labels below.
 */
export function ThinkingSlider({ options, value, onChange }: Props) {
  const { c } = useTheme();
  const count = options.length;
  const activeIdx = Math.max(0, options.findIndex((o) => o.id === value));

  const [trackW, setTrackW] = useState(0);
  const [dragIdx, setDragIdx] = useState<number | null>(null);
  const displayIdx = dragIdx ?? activeIdx;

  const widthSV = useSharedValue(0);
  const countSV = useSharedValue(count);
  const progress = useSharedValue(activeIdx);
  const pressedSV = useSharedValue(0);
  const draggingSV = useSharedValue(0);
  const lastStepSV = useSharedValue(activeIdx);
  const activeIdxSV = useSharedValue(activeIdx);
  const hasMeasured = useRef(false);

  useEffect(() => {
    countSV.set(count);
  }, [count, countSV]);

  useEffect(() => {
    activeIdxSV.set(activeIdx);
    if (!draggingSV.get()) {
      lastStepSV.set(activeIdx);
      if (hasMeasured.current) {
        progress.set(withSpring(activeIdx, spring.snappy));
      } else {
        progress.set(activeIdx);
      }
    }
  }, [activeIdx, activeIdxSV, draggingSV, lastStepSV, progress]);

  const onStepTick = useCallback((idx: number) => {
    setDragIdx(idx);
    haptic.tick();
  }, []);

  const commitStep = useCallback(
    (idx: number) => {
      const picked = options[idx];
      if (picked && picked.id !== value) onChange(picked.id);
      setDragIdx(null);
    },
    [options, value, onChange],
  );

  const cancelDrag = useCallback(() => {
    setDragIdx(null);
  }, []);

  const selectByTap = useCallback(
    (idx: number) => {
      const clamped = Math.max(0, Math.min(options.length - 1, idx));
      setDragIdx(null);
      lastStepSV.set(clamped);
      progress.set(withSpring(clamped, spring.snappy));
      const picked = options[clamped];
      if (picked && picked.id !== value) {
        haptic.selection();
        onChange(picked.id);
      }
    },
    [options, value, onChange, lastStepSV, progress],
  );

  const gesture = useMemo(() => {
    const pan = Gesture.Pan()
      .activeOffsetX([-4, 4])
      .failOffsetY([-14, 14])
      .hitSlop({ top: 12, bottom: 18 })
      .onStart((e) => {
        const w = widthSV.get();
        const maxIdx = Math.max(1, countSV.get() - 1);
        const usable = Math.max(1, w - PAD_X * 2);
        cancelAnimation(progress);
        draggingSV.set(1);
        pressedSV.set(withTiming(1, { duration: 100 }));
        const p = clamp(((e.x - PAD_X) / usable) * maxIdx, 0, maxIdx);
        progress.set(p);
        const nearest = Math.round(p);
        if (nearest !== lastStepSV.get()) {
          lastStepSV.set(nearest);
          runOnJS(onStepTick)(nearest);
        }
      })
      .onUpdate((e) => {
        const w = widthSV.get();
        const maxIdx = Math.max(1, countSV.get() - 1);
        const usable = Math.max(1, w - PAD_X * 2);
        const p = clamp(((e.x - PAD_X) / usable) * maxIdx, 0, maxIdx);
        progress.set(p);
        const nearest = Math.round(p);
        if (nearest !== lastStepSV.get()) {
          lastStepSV.set(nearest);
          runOnJS(onStepTick)(nearest);
        }
      })
      .onEnd(() => {
        const maxIdx = Math.max(1, countSV.get() - 1);
        const finalIdx = Math.round(clamp(progress.get(), 0, maxIdx));
        progress.set(withSpring(finalIdx, spring.snappy));
        runOnJS(commitStep)(finalIdx);
      })
      .onFinalize((_, success) => {
        draggingSV.set(0);
        pressedSV.set(withTiming(0, { duration: 140 }));
        if (!success) {
          const fallback = activeIdxSV.get();
          progress.set(withSpring(fallback, spring.snappy));
          lastStepSV.set(fallback);
          runOnJS(cancelDrag)();
        }
      });

    const tap = Gesture.Tap()
      .hitSlop({ top: 12, bottom: 18 })
      .onEnd((e) => {
        const w = widthSV.get();
        const maxIdx = Math.max(1, countSV.get() - 1);
        const usable = Math.max(1, w - PAD_X * 2);
        const idx = Math.round(clamp(((e.x - PAD_X) / usable) * maxIdx, 0, maxIdx));
        runOnJS(selectByTap)(idx);
      });

    return Gesture.Race(pan, tap);
  }, [widthSV, countSV, progress, draggingSV, pressedSV, lastStepSV, activeIdxSV, onStepTick, commitStep, cancelDrag, selectByTap]);

  const fillStyle = useAnimatedStyle(() => {
    const w = widthSV.get();
    if (w <= 0) return { width: 0 };
    const maxIdx = Math.max(1, countSV.get() - 1);
    const usable = Math.max(0, w - PAD_X * 2);
    const ratio = clamp(progress.get() / maxIdx, 0, 1);
    return { width: TRACK_H / 2 + ratio * (usable + TRACK_H / 2) };
  });

  const thumbStyle = useAnimatedStyle(() => {
    const w = widthSV.get();
    if (w <= 0) return { opacity: 0 };
    const maxIdx = Math.max(1, countSV.get() - 1);
    const usable = Math.max(0, w - PAD_X * 2);
    const cx = PAD_X + clamp(progress.get() / maxIdx, 0, 1) * usable;
    const scale = 1 + pressedSV.get() * 0.16;
    return {
      opacity: 1,
      transform: [{ translateX: cx - THUMB_SIZE / 2 }, { scale }],
    };
  });

  const haloStyle = useAnimatedStyle(() => {
    const w = widthSV.get();
    if (w <= 0) return { opacity: 0 };
    const maxIdx = Math.max(1, countSV.get() - 1);
    const usable = Math.max(0, w - PAD_X * 2);
    const cx = PAD_X + clamp(progress.get() / maxIdx, 0, 1) * usable;
    const scale = 0.65 + pressedSV.get() * 0.35;
    return {
      opacity: pressedSV.get() * 0.9,
      transform: [{ translateX: cx - HALO_SIZE / 2 }, { scale }],
    };
  });

  const handleLayout = (e: LayoutChangeEvent) => {
    const w = e.nativeEvent.layout.width;
    if (w > 0) {
      hasMeasured.current = true;
      widthSV.set(w);
      setTrackW(w);
    }
  };

  const usableW = Math.max(0, trackW - PAD_X * 2);
  const stepPx = count > 1 ? usableW / (count - 1) : 0;

  return (
    <View style={styles.root} onLayout={handleLayout}>
      <GestureDetector gesture={gesture}>
        <View style={styles.sliderArea}>
          {/* Track */}
          <View style={[styles.rail, { backgroundColor: c.pressed }]}>
            <Animated.View style={[styles.fill, { backgroundColor: c.accent }, fillStyle]} />
          </View>

          {/* Step markers */}
          {trackW > 0 &&
            options.map((opt, idx) => {
              const cx = PAD_X + idx * stepPx;
              const passed = idx <= displayIdx;
              return (
                <View
                  key={opt.id}
                  pointerEvents="none"
                  style={[
                    styles.dot,
                    {
                      left: cx - 2.5,
                      backgroundColor: passed ? 'rgba(255,255,255,0.68)' : c.borderStrong,
                    },
                  ]}
                />
              );
            })}

          {/* Drag glow */}
          <Animated.View
            pointerEvents="none"
            style={[styles.halo, { backgroundColor: c.accentSoft }, haloStyle]}
          />

          {/* Thumb */}
          <Animated.View
            pointerEvents="none"
            style={[
              styles.thumb,
              {
                backgroundColor: '#fff',
                borderColor: c.accent,
              },
              thumbStyle,
            ]}
          />
        </View>
      </GestureDetector>

      {/* Reserve space for ticks and labels to keep parent height stable after measurement. */}
      <View style={styles.tickRow} pointerEvents="none">
        {trackW > 0
          ? options.map((opt, idx) => {
              const cx = PAD_X + idx * stepPx;
              const active = idx === displayIdx;
              return (
                <View
                  key={opt.id}
                  style={[
                    styles.tick,
                    {
                      left: cx - 0.75,
                      height: active ? 6 : 4,
                      backgroundColor: active ? c.accent : c.borderStrong,
                    },
                  ]}
                />
              );
            })
          : null}
      </View>
      <View style={styles.labelRow}>
        {trackW > 0
          ? options.map((opt, idx) => {
              const cx = PAD_X + idx * stepPx;
              const active = idx === displayIdx;
              const isFirst = idx === 0;
              const isLast = idx === count - 1;
              const edgeW = Math.max(52, PAD_X * 2);
              const midW = Math.max(40, stepPx * 0.94);
              const posStyle = isFirst
                ? { left: Math.max(0, cx - edgeW / 2), width: edgeW, alignItems: 'center' as const }
                : isLast
                  ? { left: Math.min(trackW - edgeW, cx - edgeW / 2), width: edgeW, alignItems: 'center' as const }
                  : { left: cx - midW / 2, width: midW, alignItems: 'center' as const };
              return (
                <Pressable
                  key={opt.id}
                  onPress={() => selectByTap(idx)}
                  hitSlop={{ top: 8, bottom: 8 }}
                  style={[styles.labelSlot, posStyle]}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                  accessibilityLabel={opt.name}
                >
                  <Text
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    minimumFontScale={0.72}
                    style={[
                      styles.labelText,
                      {
                        color: active ? c.text : c.textTertiary,
                        fontWeight: active ? '600' : '500',
                        textAlign: 'center',
                      },
                    ]}
                  >
                    {opt.name}
                  </Text>
                </Pressable>
              );
            })
          : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  // Keep horizontal padding at zero. All positions and gestures use the measured root width.
  root: { paddingTop: 2, paddingBottom: 4 },
  sliderArea: { height: 34, justifyContent: 'center' },
  rail: {
    marginHorizontal: RAIL_INSET,
    height: TRACK_H,
    borderRadius: TRACK_H / 2,
    overflow: 'hidden',
  },
  fill: { height: TRACK_H, borderRadius: TRACK_H / 2 },
  dot: { position: 'absolute', width: 5, height: 5, borderRadius: 2.5 },
  halo: {
    position: 'absolute',
    left: 0,
    width: HALO_SIZE,
    height: HALO_SIZE,
    borderRadius: HALO_SIZE / 2,
  },
  thumb: {
    position: 'absolute',
    left: 0,
    width: THUMB_SIZE,
    height: THUMB_SIZE,
    borderRadius: THUMB_SIZE / 2,
    borderWidth: 2.5,
    shadowColor: '#000',
    shadowOpacity: 0.16,
    shadowRadius: 4,
    shadowOffset: { width: 0, height: 2 },
    elevation: 3,
  },
  tickRow: { height: 6, position: 'relative' },
  tick: { position: 'absolute', top: 0, width: 1.5, borderRadius: 1 },
  labelRow: { height: 20, marginTop: 3, position: 'relative' },
  labelSlot: { position: 'absolute', top: 0, bottom: 0, justifyContent: 'center' },
  labelText: { fontSize: 12, lineHeight: 16 },
});
