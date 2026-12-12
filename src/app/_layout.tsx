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
import { bindExpoConnectionPoolLifecycle } from '@/paseo/expo-lifecycle';
import { paseoDataRuntime } from '@/paseo/data-runtime';
import { connectionPool } from '@/paseo/runtime';

/**
 * @react-navigation/stack 的 timing 动画在 RN 原生层硬编码按 60fps 采样（FrameBasedAnimationDriver），
 * 在 120Hz 屏幕上会隔帧重复/跳帧；spring（SpringAnimation）按真实帧间隔推进，可跑满原生刷新率。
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

/** 设置页进出：无过冲临界阻尼弹簧，120Hz 全帧率推进，手势打断后自然衔接初速度。 */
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

/** 设置页进出的横向平移距离（dp），与模型选择器切页的手感保持一致 */
const SETTINGS_SHIFT = 32;

/**
 * 设置页进出：横向小幅平移 + 淡入淡出（类似 Android 共享轴转场）。
 * 下层主页（含长列表）完全不动，由卡片下方一层纯底色遮罩快速淡入来“盖住”它，
 * 相当于主页淡出，但不需要对主页本身做任何动画；设置页内容稍晚淡入，避免两页文字重叠。
 * 退出（含手势返回）沿同一进度反向播放。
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
    // 整屏底色只由窗口背景（SystemUI.setBackgroundColorAsync）画一次；各层容器保持透明，
    // 否则同一块屏幕会被重复填充 4 层以上，转场时每帧 GPU 超时（开发者选项「过度绘制」可见）。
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
            <Stack.Screen
              name="settings"
              options={{
                cardStyleInterpolator: settingsTransition,
                transitionSpec: { open: settingsSpring, close: settingsSpring },
                cardStyle: { backgroundColor: c.bg },
                detachPreviousScreen: false,
                cardOverlayEnabled: true,
                cardOverlay: ({ style }: { style: Animated.WithAnimatedValue<StyleProp<ViewStyle>> }) => (
                  <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: c.bg }, style]} />
                ),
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
          <LinkSheetHost />
          <ToastHost />
        </ThemeProvider>
      </KeyboardProvider>
    </GestureHandlerRootView>
  );
}
