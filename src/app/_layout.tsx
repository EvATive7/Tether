import { DarkTheme, DefaultTheme, ThemeProvider } from 'expo-router';
import { CardStyleInterpolators, Stack, type StackCardStyleInterpolator } from 'expo-router/js-stack';
import { useLocales } from 'expo-localization';
import { StatusBar } from 'expo-status-bar';
import * as SystemUI from 'expo-system-ui';
import { useEffect, useMemo } from 'react';
import { Appearance, AppState, Easing, StyleSheet, useWindowDimensions } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { KeyboardProvider } from 'react-native-keyboard-controller';

import { applyLanguageSetting, resolveLanguage } from '@/i18n';
import { useApp } from '@/store/app';
import { useTheme } from '@/theme';
import { SheetHost } from '@/ui/Sheet';
import { ToastHost } from '@/ui/Toast';
import { bindExpoConnectionPoolLifecycle } from '@/paseo/expo-lifecycle';
import { paseoDataRuntime } from '@/paseo/data-runtime';
import { connectionPool } from '@/paseo/runtime';

const fastTiming = {
  animation: 'timing' as const,
  config: { duration: 200, easing: Easing.out(Easing.cubic) },
};

/** 仅平推当前页，不移动下层包含长列表的主页，也不叠加半透明遮罩/阴影，避免进出设置掉帧。 */
const slideFromRight: StackCardStyleInterpolator = ({ current, layouts: { screen } }) => ({
  cardStyle: {
    transform: [
      {
        translateX: current.progress.interpolate({
          inputRange: [0, 1],
          outputRange: [screen.width, 0],
          extrapolate: 'clamp',
        }),
      },
    ],
  },
});

export default function RootLayout() {
  const { c, scheme } = useTheme();
  const base = scheme === 'dark' ? DarkTheme : DefaultTheme;
  const mode = useApp((s) => s.settings.theme);
  const language = useApp((s) => s.settings.language);
  const { width, height } = useWindowDimensions();

  // 系统语言变了就重算一次；`useLocales` 在 Android 上会跟着系统设置实时更新。
  const locales = useLocales();
  const systemLanguage = useMemo(() => resolveLanguage(locales), [locales]);

  useEffect(() => {
    applyLanguageSetting(language);
  }, [language, systemLanguage]);

  useEffect(() => {
    void connectionPool.start().catch(() => undefined);
    void paseoDataRuntime.start().catch(() => undefined);
    const removeLifecycle = bindExpoConnectionPoolLifecycle(connectionPool);
    // 心跳里的 focusedAgentId 跟着「正在看哪个对话」走；退到后台就清空。
    const appState = AppState.addEventListener('change', (state) => {
      paseoDataRuntime.setAppFocused(state === 'active');
    });
    return () => {
      appState.remove();
      removeLifecycle();
    };
  }, []);

  // 应用内强制浅色/深色时，让原生部件（开关、文字选择菜单、弹窗）也跟着走
  useEffect(() => {
    Appearance.setColorScheme(mode === 'system' ? 'unspecified' : mode);
  }, [mode]);

  useEffect(() => {
    SystemUI.setBackgroundColorAsync(c.bg).catch(() => {});
  }, [c.bg]);

  return (
    <GestureHandlerRootView style={{ flex: 1, backgroundColor: c.bg }}>
      <KeyboardProvider>
        <ThemeProvider value={{ ...base, colors: { ...base.colors, background: c.bg, card: c.bg, text: c.text, border: c.border } }}>
          <StatusBar style={scheme === 'dark' ? 'light' : 'dark'} />
          <Stack
            screenOptions={{
              headerShown: false,
              cardStyle: { backgroundColor: c.bg },
              cardOverlayEnabled: true,
              transitionSpec: { open: fastTiming, close: fastTiming },
            }}
          >
            <Stack.Screen name="index" options={{ gestureEnabled: false }} />
            <Stack.Screen
              name="settings"
              options={{
                cardStyleInterpolator: slideFromRight,
                cardStyle: { backgroundColor: c.bg, borderLeftWidth: StyleSheet.hairlineWidth, borderLeftColor: c.border },
                detachPreviousScreen: false,
                cardOverlayEnabled: false,
                shadowEnabled: false,
                gestureEnabled: true,
                gestureDirection: 'horizontal',
                gestureResponseDistance: width,
              }}
            />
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
          <ToastHost />
        </ThemeProvider>
      </KeyboardProvider>
    </GestureHandlerRootView>
  );
}
