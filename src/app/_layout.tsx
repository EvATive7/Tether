import { DarkTheme, DefaultTheme, ThemeProvider } from 'expo-router';
import { CardStyleInterpolators, Stack, type StackCardStyleInterpolator } from 'expo-router/js-stack';
import { useLocales } from 'expo-localization';
import { StatusBar } from 'expo-status-bar';
import * as SystemUI from 'expo-system-ui';
import { useEffect, useMemo } from 'react';
import { Animated, Appearance, AppState, type StyleProp, StyleSheet, useWindowDimensions, type ViewStyle } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { KeyboardProvider } from 'react-native-keyboard-controller';

import { applyLanguageSetting, resolveLanguage } from '@/i18n';
import { LinkSheetHost } from '@/chat/LinkSheet';
import { useApp } from '@/store/app';
import { useTheme } from '@/theme';
import { SheetHost } from '@/ui/Sheet';
import { ToastHost } from '@/ui/Toast';
import { checkOnStartup } from '@/update/app';
import { bindExpoConnectionPoolLifecycle } from '@/paseo/expo-lifecycle';
import { paseoDataRuntime } from '@/paseo/data-runtime';
import { connectionPool } from '@/paseo/runtime';

/**
 * RN's FrameBasedAnimationDriver samples stack timing animations at a fixed 60 fps.
 * This skips frames at 120 Hz. SpringAnimation uses actual frame times to keep up.
 */
const fastSpring = {
  animation: 'spring' as const,
  config: {
    stiffness: 700,
    damping: 50,
    mass: 0.9,
    overshootClamping: true,
    restDisplacementThreshold: 1,
    restSpeedThreshold: 2,
  },
};

/** Critically damped settings transition with no overshoot at 120 Hz. */
const settingsSpring = {
  animation: 'spring' as const,
  config: {
    stiffness: 520,
    damping: 43,
    mass: 0.9,
    overshootClamping: true,
    restDisplacementThreshold: 0.5,
    restSpeedThreshold: 1,
  },
};

/** Horizontal travel in dp matches the model picker. */
const SETTINGS_SHIFT = 32;

/**
 * Slide and fade settings like Android's shared axis transition.
 * Keep the long home list still. Fade in a solid overlay under the card
 * before fading in settings so the two screens' text never overlaps.
 * Reverse on exit.
 */
const settingsTransition: StackCardStyleInterpolator = ({ current }) => ({
  cardStyle: {
    opacity: current.progress.interpolate({ inputRange: [0.12, 0.7], outputRange: [0, 1], extrapolate: 'clamp' }),
    transform: [
      {
        translateX: current.progress.interpolate({
          inputRange: [0, 1],
          outputRange: [SETTINGS_SHIFT, 0],
          extrapolate: 'clamp',
        }),
      },
    ],
  },
  overlayStyle: {
    opacity: current.progress.interpolate({ inputRange: [0, 0.4], outputRange: [0, 1], extrapolate: 'clamp' }),
  },
});

export const unstable_settings = { anchor: 'index' };

export default function RootLayout() {
  const { c, scheme } = useTheme();
  const base = scheme === 'dark' ? DarkTheme : DefaultTheme;
  const mode = useApp((s) => s.settings.theme);
  const language = useApp((s) => s.settings.language);
  const { height } = useWindowDimensions();
  const settingsOptions = {
    cardStyle: { backgroundColor: c.bg },
    cardOverlayEnabled: true,
    cardStyleInterpolator: settingsTransition,
    transitionSpec: { open: settingsSpring, close: settingsSpring },
    detachPreviousScreen: false,
    cardOverlay: ({ style }: { style: Animated.WithAnimatedValue<StyleProp<ViewStyle>> }) => (
      <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: c.bg }, style]} />
    ),
    shadowEnabled: false,
    // Full-screen back gestures intercept vertical ScrollView drags on Android.
    gestureEnabled: false,
  };

  // Recompute on language changes. Android updates useLocales live.
  const locales = useLocales();
  const systemLanguage = useMemo(() => resolveLanguage(locales), [locales]);

  useEffect(() => {
    applyLanguageSetting(language);
  }, [language, systemLanguage]);

  useEffect(() => {
    checkOnStartup();
    void connectionPool.start().catch(() => undefined);
    void paseoDataRuntime.start().catch(() => undefined);
    const removeLifecycle = bindExpoConnectionPoolLifecycle(connectionPool);
    // Report the visible conversation as focusedAgentId and clear it in the background.
    const appState = AppState.addEventListener('change', (state) => {
      paseoDataRuntime.setAppFocused(state === 'active');
    });
    return () => {
      appState.remove();
      removeLifecycle();
    };
  }, []);

  // Match native switches, selection menus and dialogs to the app theme.
  useEffect(() => {
    Appearance.setColorScheme(mode === 'system' ? 'unspecified' : mode);
  }, [mode]);

  useEffect(() => {
    SystemUI.setBackgroundColorAsync(c.bg).catch(() => {});
  }, [c.bg]);

  return (
    // Paint the background once via SystemUI.setBackgroundColorAsync and keep containers transparent.
    // Four or more layers of overdraw exceed the GPU frame budget during transitions.
    <GestureHandlerRootView style={{ flex: 1 }}>
      <KeyboardProvider>
        <ThemeProvider value={{ ...base, colors: { ...base.colors, background: 'transparent', card: c.bg, text: c.text, border: c.border } }}>
          <StatusBar style={scheme === 'dark' ? 'light' : 'dark'} />
          <Stack
            screenOptions={{
              headerShown: false,
              cardStyle: { backgroundColor: c.bg },
              cardOverlayEnabled: true,
              transitionSpec: { open: fastSpring, close: fastSpring },
            }}
          >
            <Stack.Screen name="index" options={{ gestureEnabled: false, cardStyle: { backgroundColor: 'transparent' } }} />
            <Stack.Screen name="context" options={settingsOptions} />
            <Stack.Screen name="new-workspace" options={settingsOptions} />
            <Stack.Screen name="settings" options={settingsOptions} />
            <Stack.Screen name="usage" options={settingsOptions} />
            <Stack.Screen name="subagent" options={settingsOptions} />
            <Stack.Screen
              name="scan"
              options={{
                cardStyleInterpolator: CardStyleInterpolators.forBottomSheetAndroid,
                gestureEnabled: true,
                gestureDirection: 'vertical',
                gestureResponseDistance: height * 0.4,
              }}
            />
            <Stack.Screen
              name="viewer"
              options={{
                presentation: 'transparentModal',
                animation: 'fade',
                detachPreviousScreen: false,
                cardOverlayEnabled: false,
                cardStyle: { backgroundColor: 'transparent' },
                gestureEnabled: false,
              }}
            />
          </Stack>
          <SheetHost />
          <LinkSheetHost />
          <ToastHost />
        </ThemeProvider>
      </KeyboardProvider>
    </GestureHandlerRootView>
  );
}
