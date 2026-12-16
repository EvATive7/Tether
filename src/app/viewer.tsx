import { Image } from 'expo-image';
import { router, useLocalSearchParams } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import X from 'lucide-react-native/icons/x';
import { useState } from 'react';
import { StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  interpolate,
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { isDeviceLocalUri } from '@/chat/local-image-uri';
import { useTranslation } from 'react-i18next';
import { Tap } from '@/ui/Tap';

/** Image viewer with pinch and double-tap zoom and swipe-down dismissal. */
export default function Viewer() {
  const { t } = useTranslation();
  const params = useLocalSearchParams<{ uri?: string | string[] }>();
  const uriParam = typeof params.uri === 'string' ? params.uri : null;
  const uri = isDeviceLocalUri(uriParam) || /^https?:\/\//i.test(uriParam ?? '') ? uriParam : null;
  const [failedUri, setFailedUri] = useState<string | null>(null);
  const imageUnavailable = uri !== null && failedUri === uri;
  const insets = useSafeAreaInsets();
  const { width: W, height: H } = useWindowDimensions();
  const scale = useSharedValue(1);
  const baseScale = useSharedValue(1);
  const tx = useSharedValue(0);
  const ty = useSharedValue(0);
  const startX = useSharedValue(0);
  const startY = useSharedValue(0);
  const dismiss = useSharedValue(0);

  const close = () => router.back();

  const pinch = Gesture.Pinch()
    .onStart(() => {
      baseScale.set(scale.get());
    })
    .onUpdate((e) => {
      scale.set(Math.max(0.8, Math.min(5, baseScale.get() * e.scale)));
    })
    .onEnd(() => {
      if (scale.get() < 1) {
        scale.set(withSpring(1));
        tx.set(withSpring(0));
        ty.set(withSpring(0));
      }
    });

  const pan = Gesture.Pan()
    .onStart(() => {
      startX.set(tx.get());
      startY.set(ty.get());
    })
    .onUpdate((e) => {
      if (scale.get() > 1.01) {
        tx.set(startX.get() + e.translationX);
        ty.set(startY.get() + e.translationY);
      } else {
        dismiss.set(Math.max(0, e.translationY));
      }
    })
    .onEnd((e) => {
      if (scale.get() <= 1.01) {
        if (dismiss.get() > 140 || e.velocityY > 1000) {
          dismiss.set(withTiming(800, { duration: 180 }));
          runOnJS(close)();
        } else dismiss.set(withSpring(0));
      } else {
        // Ease the zoomed image back into view on release.
        const maxX = ((scale.get() - 1) * W) / 2;
        const maxY = ((scale.get() - 1) * H) / 2;
        tx.set(withSpring(Math.min(maxX, Math.max(-maxX, tx.get())), { damping: 32, stiffness: 320, overshootClamping: true }));
        ty.set(withSpring(Math.min(maxY, Math.max(-maxY, ty.get())), { damping: 32, stiffness: 320, overshootClamping: true }));
      }
    });

  const doubleTap = Gesture.Tap()
    .numberOfTaps(2)
    .onEnd(() => {
      const zoomed = scale.get() > 1.01;
      scale.set(withSpring(zoomed ? 1 : 2.5, { damping: 32, stiffness: 320, overshootClamping: true }));
      tx.set(withSpring(0, { damping: 32, stiffness: 320, overshootClamping: true }));
      ty.set(withSpring(0, { damping: 32, stiffness: 320, overshootClamping: true }));
    });

  const gesture = Gesture.Simultaneous(pinch, pan, doubleTap);

  const imgStyle = useAnimatedStyle(() => ({
    transform: [
      { translateX: tx.get() },
      { translateY: ty.get() + dismiss.get() },
      { scale: scale.get() * interpolate(dismiss.get(), [0, 400], [1, 0.85], 'clamp') },
    ],
  }));
  const bgStyle = useAnimatedStyle(() => ({ opacity: interpolate(dismiss.get(), [0, 300], [1, 0], 'clamp') }));

  return (
    <View style={styles.root}>
      <StatusBar style="light" />
      <Animated.View style={[StyleSheet.absoluteFill, styles.bg, bgStyle]} />
      {uri && !imageUnavailable ? (
        <GestureDetector gesture={gesture}>
          <Animated.View style={[styles.fill, imgStyle]}>
            <Image source={{ uri }} style={styles.fill} contentFit="contain" onError={() => setFailedUri(uri)} />
          </Animated.View>
        </GestureDetector>
      ) : (
        <View style={styles.missing}>
          <Text style={styles.missingText}>{uri ? t('chat.imageMissing') : t('viewer.noLocalCopy')}</Text>
        </View>
      )}
      <Animated.View style={[styles.top, { top: insets.top + 4 }, bgStyle]}>
        <Tap onPress={close} hitSlop={10} style={styles.close} accessibilityLabel={t('common.close')}>
          <X size={24} color="#fff" />
        </Tap>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  bg: { backgroundColor: '#000' },
  fill: { flex: 1 },
  top: { position: 'absolute', left: 8 },
  close: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.12)',
  },
  missing: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 32 },
  missingText: { color: '#fff', textAlign: 'center' },
});
