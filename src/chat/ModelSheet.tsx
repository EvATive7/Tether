import ArrowLeft from 'lucide-react-native/icons/arrow-left';
import ChevronRight from 'lucide-react-native/icons/chevron-right';
import Layers from 'lucide-react-native/icons/layers';
import X from 'lucide-react-native/icons/x';
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { type LayoutChangeEvent, Pressable, StyleSheet, Text, View } from 'react-native';
import { Gesture, GestureDetector, ScrollView } from 'react-native-gesture-handler';
import Animated, {
  cancelAnimation,
  Easing,
  interpolate,
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';

import { errorCodeOf, errorKey } from '@/i18n/errors';
import { paseoDataRuntime } from '@/paseo/data-runtime';
import { providerOf, providersForHost, useActiveConfig, useApp } from '@/store/app';
import { radius, spring, type, useTheme } from '@/theme';
import type { AgentConfig, Option } from '@/types';
import { SheetPortal, SheetSection } from '@/ui/Sheet';
import { SheetRow } from '@/ui/SheetRow';
import { Tap } from '@/ui/Tap';
import { toast } from '@/ui/Toast';
import { resolveModeVisuals } from './mode-icons';
import { ThinkingSlider } from './ThinkingSlider';

type Props = { visible: boolean; onClose: () => void };
type Page = 'provider' | 'config' | 'moreModels';
type PageSlot = { id: number; page: Page; height: number };
type LeavingSlot = PageSlot & { shrinkTo: number | null };

const FEATURED_MODEL_LIMIT = 4;
const CARD_TIMING = { duration: 250, easing: Easing.bezier(0.2, 0, 0, 1) };

function selectFeaturedModels(models: Option[], selectedId: string): Option[] {
  if (models.length <= FEATURED_MODEL_LIMIT) return models;
  const head = models.slice(0, FEATURED_MODEL_LIMIT);
  if (head.some((m) => m.id === selectedId)) return head;
  const selected = models.find((m) => m.id === selectedId);
  return selected ? [...models.slice(0, FEATURED_MODEL_LIMIT - 1), selected] : head;
}

/**
 * 仿照 Claude 底部弹层的多页选择器（Provider 选择 / 模型与权限配置 / 更多模型）：
 * 每一页作为独立卡片只做一次布局，切页全程只用 GPU translateY + opacity 过渡，
 * 彻底避免嵌套 ScrollView（如 Pi 24 个模型）在高度动画中每帧重排导致的卡顿。
 */
export function ModelSheet({ visible, onClose }: Props) {
  const { config, locked } = useActiveConfig();
  const hostId = useApp((s) => s.hostId);
  const providers = providersForHost(hostId);
  const initialPage: Page = !locked && !config.provider && providers.length > 0 ? 'provider' : 'config';

  const [sessionKey, setSessionKey] = useState(0);
  const [wasVisible, setWasVisible] = useState(visible);
  if (visible !== wasVisible) {
    setWasVisible(visible);
    if (visible) setSessionKey((k) => k + 1);
  }

  const backActionRef = useRef<() => void>(onClose);

  return (
    <SheetPortal visible={visible} onClose={() => backActionRef.current()}>
      {(mounted, onUnmounted) =>
        mounted ? (
          <ModelSheetOverlay
            key={sessionKey}
            visible={visible}
            initialPage={initialPage}
            onClose={onClose}
            onUnmounted={onUnmounted}
            backActionRef={backActionRef}
          />
        ) : null}
    </SheetPortal>
  );
}

function ModelSheetOverlay({
  visible,
  initialPage,
  onClose,
  onUnmounted,
  backActionRef,
}: {
  visible: boolean;
  initialPage: Page;
  onClose: () => void;
  onUnmounted: () => void;
  backActionRef: { current: () => void };
}) {
  const { t } = useTranslation();
  const { c, scheme } = useTheme();
  const insets = useSafeAreaInsets();
  const { config, locked } = useActiveConfig();
  const activeId = useApp((s) => s.activeId);
  const hostId = useApp((s) => s.hostId);
  const providers = providersForHost(hostId);
  const setDraft = useApp((s) => s.setDraftConfig);
  const setConv = useApp((s) => s.setConversationConfig);
  const provider = providerOf(config.provider, hostId);

  const [active, setActive] = useState<PageSlot>(() => ({ id: 1, page: initialPage, height: 0 }));
  const [leaving, setLeaving] = useState<LeavingSlot | null>(null);
  const [isGrowing, setIsGrowing] = useState<boolean | null>(null);

  const effectivePage: Page = locked && active.page === 'provider' ? 'config' : active.page;

  const navigateTo = useCallback(
    (nextPage: Page) => {
      if (nextPage === effectivePage) return;
      if (active.height > 0) {
        setLeaving({ id: active.id, page: effectivePage, height: active.height, shrinkTo: null });
      } else {
        setLeaving(null);
      }
      setIsGrowing(null);
      setActive((cur) => ({ id: cur.id + 1, page: nextPage, height: 0 }));
    },
    [effectivePage, active.id, active.height],
  );

  const handleBack = useCallback(() => {
    if (effectivePage === 'moreModels') {
      navigateTo('config');
      return;
    }
    if (effectivePage === 'config' && !locked && providers.length > 1) {
      navigateTo('provider');
      return;
    }
    onClose();
  }, [effectivePage, locked, providers.length, navigateTo, onClose]);

  useEffect(() => {
    backActionRef.current = handleBack;
  }, [backActionRef, handleBack]);

  const scrimSV = useSharedValue(0);
  const dismissY = useSharedValue(0);
  const currentH = useSharedValue(0);

  useEffect(() => {
    if (visible) {
      cancelAnimation(dismissY);
      dismissY.set(0);
      scrimSV.set(withTiming(1, { duration: 220, easing: Easing.out(Easing.cubic) }));
    } else {
      cancelAnimation(dismissY);
      const h = currentH.get() || 500;
      const cur = Math.max(0, dismissY.get());
      const dur = Math.max(90, Math.round((1 - Math.min(1, cur / h)) * 170));
      scrimSV.set(withTiming(0, { duration: dur, easing: Easing.out(Easing.cubic) }));
      dismissY.set(
        withTiming(h, { duration: dur, easing: Easing.out(Easing.cubic) }, (fin) => {
          if (fin) runOnJS(onUnmounted)();
        }),
      );
    }
  }, [visible, dismissY, scrimSV, currentH, onUnmounted]);

  const scrimStyle = useAnimatedStyle(() => {
    const h = currentH.get();
    const dragFade = h > 0 ? interpolate(dismissY.get(), [0, h], [1, 0], 'clamp') : 1;
    return { opacity: scrimSV.get() * dragFade };
  });

  const dismissStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: Math.max(dismissY.get(), -16) }],
  }));

  const buildPan = useCallback(
    (enabled: boolean) =>
      Gesture.Pan()
        .enabled(enabled && visible)
        .activeOffsetY([-6, 6])
        .onStart(() => {
          cancelAnimation(dismissY);
        })
        .onChange((e) => {
          const next = dismissY.get() + e.changeY;
          dismissY.set(next < 0 ? next * 0.12 : next);
        })
        .onEnd((e) => {
          const h = currentH.get();
          if ((h > 0 && dismissY.get() > h * 0.25) || e.velocityY > 650) {
            runOnJS(onClose)();
          } else {
            dismissY.set(withSpring(0, spring.sheet));
          }
        }),
    [visible, dismissY, currentH, onClose],
  );

  const finishLeaving = useCallback((id: number) => {
    setLeaving((cur) => (cur?.id === id ? null : cur));
    setIsGrowing(null);
  }, []);

  const handleMeasured = useCallback(
    (slotId: number, h: number) => {
      if (slotId !== active.id) return;
      currentH.set(h);
      setActive((cur) => (cur.id === slotId && cur.height !== h ? { ...cur, height: h } : cur));
      if (leaving && isGrowing === null) {
        if (h >= leaving.height) {
          setIsGrowing(true);
        } else {
          setIsGrowing(false);
          setLeaving((cur) => (cur && cur.id === leaving.id ? { ...cur, shrinkTo: h } : cur));
        }
      }
    },
    [active.id, leaving, isGrowing, currentH],
  );

  const update = (patch: Partial<AgentConfig>) => {
    if (activeId) {
      setConv(activeId, patch);
      void paseoDataRuntime.updateConfiguration(activeId, patch).catch((error: unknown) => {
        const code = errorCodeOf(error);
        toast(code ? t(errorKey(code)) : t('model.updateFailed'));
      });
    } else {
      setDraft(patch);
      void paseoDataRuntime.persistConfig(hostId, useApp.getState().draftConfig).catch(() => toast(t('model.defaultSaveFailed')));
    }
  };

  const selectModel = (modelId: string) => {
    const modelThinking = provider.thinkingByModel?.[modelId] ?? provider.thinking;
    const thinkingId = modelThinking.some((option) => option.id === config.thinkingId)
      ? config.thinkingId
      : provider.defaultThinkingByModel?.[modelId] ?? modelThinking[0]?.id ?? '';
    update({ modelId, thinkingId });
  };

  const thinkingOptions = provider.thinkingByModel?.[config.modelId] ?? provider.thinking;
  const featuredModels = selectFeaturedModels(provider.models, config.modelId);
  const hasMoreModels = provider.models.length > FEATURED_MODEL_LIMIT;

  const renderPage = (targetPage: Page) => {
    if (targetPage === 'provider') {
      return {
        title: t('model.chooseProvider'),
        canBack: false,
        scrollable: false,
        content: (
          <SheetSection>
            {providers.map((p) => (
              <SheetRow
                key={p.id}
                icon={Layers}
                label={p.name}
                description={t('model.available', { count: p.models.length })}
                selected={p.id === config.provider}
                onPress={() => {
                  if (p.id !== config.provider) update({ provider: p.id });
                  navigateTo('config');
                }}
              />
            ))}
          </SheetSection>
        ),
      };
    }
    if (targetPage === 'moreModels') {
      return {
        title: t('model.moreModels'),
        canBack: true,
        scrollable: true,
        content: (
          <View>
            {provider.models.map((m) => (
              <SheetRow
                key={m.id}
                label={m.name}
                description={m.description}
                selected={m.id === config.modelId}
                onPress={() => {
                  selectModel(m.id);
                  navigateTo('config');
                }}
              />
            ))}
          </View>
        ),
      };
    }
    return {
      title: provider.name || t('model.title'),
      canBack: !locked && providers.length > 1,
      scrollable: provider.modes.length > 3,
      content: (
        <>
          <SheetSection label={t('model.models')}>
            {provider.models.length === 0 ? (
              <Text style={[type.bodySmall, styles.empty, { color: c.textTertiary }]}>{t('model.noModels')}</Text>
            ) : (
              <>
                {featuredModels.map((m) => (
                  <SheetRow
                    key={m.id}
                    label={m.name}
                    description={m.description}
                    selected={m.id === config.modelId}
                    onPress={() => selectModel(m.id)}
                  />
                ))}
                {hasMoreModels ? (
                  <SheetRow
                    label={t('model.moreModels')}
                    trailing={<ChevronRight size={18} color={c.textTertiary} />}
                    onPress={() => navigateTo('moreModels')}
                  />
                ) : null}
              </>
            )}
          </SheetSection>

          {thinkingOptions.length > 1 ? (
            <SheetSection label={t('model.thinking')}>
              <ThinkingSlider
                options={thinkingOptions}
                value={config.thinkingId}
                onChange={(thinkingId) => update({ thinkingId })}
              />
            </SheetSection>
          ) : null}

          {provider.modes.length > 1 ? (
            <SheetSection label={t('model.permissionMode')}>
              {provider.modes.map((m) => {
                const { Icon, color } = resolveModeVisuals(m, c, scheme);
                return (
                  <SheetRow
                    key={m.id}
                    leading={<Icon size={20} color={color} strokeWidth={1.8} />}
                    label={m.name}
                    description={m.description}
                    selected={m.id === config.modeId}
                    onPress={() => update({ modeId: m.id })}
                  />
                );
              })}
            </SheetSection>
          ) : null}
        </>
      ),
    };
  };

  const activeSpec = renderPage(effectivePage);
  const leavingSpec = visible && leaving ? renderPage(leaving.page) : null;

  return (
    <View style={StyleSheet.absoluteFill} pointerEvents={visible ? 'auto' : 'none'}>
      <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: c.sheetScrim }, scrimStyle]}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel={t('sheet.close')} />
      </Animated.View>

      <Animated.View style={[StyleSheet.absoluteFill, dismissStyle]} pointerEvents="box-none">
        {visible && leaving && leavingSpec ? (
          <LeavingCard
            key={leaving.id}
            slot={leaving}
            title={leavingSpec.title}
            canBack={leavingSpec.canBack}
            bottomInset={insets.bottom}
            onDone={() => finishLeaving(leaving.id)}
          >
            {leavingSpec.content}
          </LeavingCard>
        ) : null}

        <ActiveCard
          key={active.id}
          leavingHeight={visible ? leaving?.height ?? null : null}
          isGrowing={isGrowing}
          title={activeSpec.title}
          canBack={activeSpec.canBack}
          scrollable={activeSpec.scrollable}
          bottomInset={insets.bottom}
          buildPan={buildPan}
          onLeftPress={handleBack}
          onMeasured={(h) => handleMeasured(active.id, h)}
          onTransitionEnd={leaving ? () => finishLeaving(leaving.id) : undefined}
        >
          {activeSpec.content}
        </ActiveCard>
      </Animated.View>
    </View>
  );
}

function ActiveCard({
  leavingHeight,
  isGrowing,
  title,
  canBack,
  scrollable,
  bottomInset,
  buildPan,
  onLeftPress,
  onMeasured,
  onTransitionEnd,
  children,
}: {
  leavingHeight: number | null;
  isGrowing: boolean | null;
  title: string;
  canBack: boolean;
  scrollable: boolean;
  bottomInset: number;
  buildPan: (enabled: boolean) => ReturnType<typeof Gesture.Pan>;
  onLeftPress: () => void;
  onMeasured: (height: number) => void;
  onTransitionEnd?: () => void;
  children: ReactNode;
}) {
  const { t } = useTranslation();
  const { c } = useTheme();
  const cardY = useSharedValue(2000);
  const cardOpacity = useSharedValue(leavingHeight !== null ? 0 : 1);
  const contentOpacity = useSharedValue(leavingHeight !== null ? 0 : 1);
  const measuredRef = useRef(false);

  const sheetPan = useMemo(() => buildPan(!scrollable), [buildPan, scrollable]);
  const handlePan = useMemo(() => buildPan(scrollable), [buildPan, scrollable]);

  const cardStyle = useAnimatedStyle(() => ({
    opacity: cardOpacity.get(),
    transform: [{ translateY: cardY.get() }],
  }));
  const contentStyle = useAnimatedStyle(() => ({
    opacity: contentOpacity.get(),
  }));

  const handleLayout = (e: LayoutChangeEvent) => {
    const h = Math.round(e.nativeEvent.layout.height);
    if (h <= 0) return;
    onMeasured(h);
    if (measuredRef.current) return;
    measuredRef.current = true;

    if (leavingHeight === null) {
      // 首次打开：直接从底部滑入
      cardY.set(h);
      cardOpacity.set(1);
      contentOpacity.set(1);
      cardY.set(withTiming(0, { duration: 230, easing: Easing.bezier(0.2, 0, 0, 1) }));
    } else if (h > leavingHeight) {
      // 变高：新卡片从旧卡片上沿起步，纯 GPU 上滑 + 内容渐显
      cardY.set(h - leavingHeight);
      cardOpacity.set(1);
      contentOpacity.set(withDelay(30, withTiming(1, { duration: 170, easing: Easing.out(Easing.cubic) })));
      cardY.set(
        withTiming(0, CARD_TIMING, (fin) => {
          if (fin && onTransitionEnd) runOnJS(onTransitionEnd)();
        }),
      );
    } else if (h === leavingHeight) {
      // 等高：直接原地淡入切换
      cardY.set(0);
      cardOpacity.set(1);
      contentOpacity.set(
        withTiming(1, { duration: 170, easing: Easing.out(Easing.cubic) }, (fin) => {
          if (fin && onTransitionEnd) runOnJS(onTransitionEnd)();
        }),
      );
    } else {
      // 变矮：新卡片直接就位在底层，由上层的 LeavingCard 平滑下滑退场
      cardY.set(0);
      cardOpacity.set(1);
      contentOpacity.set(1);
    }
  };

  const zIndex = leavingHeight === null ? 2 : isGrowing === null ? 0 : isGrowing ? 3 : 1;

  return (
    <GestureDetector gesture={sheetPan}>
      <Animated.View
        onLayout={handleLayout}
        style={[
          styles.card,
          { backgroundColor: c.surface, zIndex },
          cardStyle,
        ]}
        pointerEvents={leavingHeight !== null && isGrowing === null ? 'none' : 'auto'}
      >
        <GestureDetector gesture={handlePan}>
          <View style={styles.header}>
            <View style={styles.handleWrap}>
              <View style={[styles.handle, { backgroundColor: c.borderStrong }]} />
            </View>
            <View style={styles.titleRow}>
              <View style={styles.leftBtnWrap}>
                <Tap
                  haptics="tap"
                  onPress={onLeftPress}
                  style={styles.leftBtn}
                  accessibilityLabel={canBack ? t('sheet.backToPrevious') : t('sheet.close')}
                >
                  {canBack ? <ArrowLeft size={20} color={c.text} strokeWidth={2} /> : <X size={20} color={c.text} strokeWidth={2} />}
                </Tap>
              </View>
              <Text numberOfLines={1} style={[styles.title, { color: c.text }]}>
                {title}
              </Text>
            </View>
          </View>
        </GestureDetector>
        <Animated.View style={[styles.bodyWrap, contentStyle]}>
          <ScrollView
            style={styles.body}
            contentContainerStyle={[styles.bodyContent, { paddingBottom: bottomInset + 12 }]}
            scrollEnabled={scrollable}
            showsVerticalScrollIndicator={scrollable}
            keyboardShouldPersistTaps="handled"
            overScrollMode="never"
            nestedScrollEnabled
          >
            {children}
          </ScrollView>
        </Animated.View>
      </Animated.View>
    </GestureDetector>
  );
}

function LeavingCard({
  slot,
  title,
  canBack,
  bottomInset,
  onDone,
  children,
}: {
  slot: LeavingSlot;
  title: string;
  canBack: boolean;
  bottomInset: number;
  onDone: () => void;
  children: ReactNode;
}) {
  const { c } = useTheme();
  const cardY = useSharedValue(0);
  const cardOpacity = useSharedValue(1);
  const contentOpacity = useSharedValue(1);
  const startedRef = useRef(false);

  useEffect(() => {
    if (slot.shrinkTo === null || startedRef.current) return;
    startedRef.current = true;
    const delta = Math.max(0, slot.height - slot.shrinkTo);
    contentOpacity.set(withTiming(0, { duration: 120, easing: Easing.out(Easing.cubic) }));
    cardOpacity.set(withDelay(180, withTiming(0, { duration: 70 })));
    cardY.set(
      withTiming(delta, CARD_TIMING, (fin) => {
        if (fin) runOnJS(onDone)();
      }),
    );
  }, [slot.shrinkTo, slot.height, cardY, cardOpacity, contentOpacity, onDone]);

  const cardStyle = useAnimatedStyle(() => ({
    opacity: cardOpacity.get(),
    transform: [{ translateY: cardY.get() }],
  }));
  const contentStyle = useAnimatedStyle(() => ({
    opacity: contentOpacity.get(),
  }));

  return (
    <Animated.View
      pointerEvents="none"
      style={[styles.card, { backgroundColor: c.surface, zIndex: 2 }, cardStyle]}
    >
      <View style={styles.header}>
        <View style={styles.handleWrap}>
          <View style={[styles.handle, { backgroundColor: c.borderStrong }]} />
        </View>
        <View style={styles.titleRow}>
          <View style={styles.leftBtnWrap}>
            <View style={styles.leftBtn}>
              {canBack ? <ArrowLeft size={20} color={c.text} strokeWidth={2} /> : <X size={20} color={c.text} strokeWidth={2} />}
            </View>
          </View>
          <Text numberOfLines={1} style={[styles.title, { color: c.text }]}>
            {title}
          </Text>
        </View>
      </View>
      <Animated.View style={[styles.bodyWrap, contentStyle]}>
        <View style={[styles.bodyContent, { paddingBottom: bottomInset + 12 }]}>
          {children}
        </View>
      </Animated.View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  card: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    borderTopLeftRadius: radius.xl + 6,
    borderTopRightRadius: radius.xl + 6,
    maxHeight: '88%',
    overflow: 'hidden',
  },
  header: { paddingHorizontal: 16 },
  handleWrap: { alignItems: 'center', paddingTop: 8, paddingBottom: 6 },
  handle: { width: 36, height: 4.5, borderRadius: 3 },
  titleRow: { justifyContent: 'center', minHeight: 34, marginTop: 2, marginBottom: 10 },
  leftBtnWrap: { position: 'absolute', left: -6, zIndex: 1 },
  leftBtn: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center' },
  title: { ...type.title, fontWeight: '600', textAlign: 'center', paddingHorizontal: 36 },
  bodyWrap: { flexShrink: 1 },
  body: { flexGrow: 0, flexShrink: 1 },
  bodyContent: { paddingHorizontal: 16 },
  empty: { paddingVertical: 12, paddingHorizontal: 4 },
});
