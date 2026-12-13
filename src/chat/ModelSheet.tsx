import ArrowLeft from 'lucide-react-native/icons/arrow-left';
import ChevronRight from 'lucide-react-native/icons/chevron-right';
import SlidersHorizontal from 'lucide-react-native/icons/sliders-horizontal';
import X from 'lucide-react-native/icons/x';
import { memo, type ReactNode, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { type LayoutChangeEvent, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { Gesture, GestureDetector, ScrollView } from 'react-native-gesture-handler';
import Animated, {
  cancelAnimation,
  Easing,
  interpolate,
  runOnJS,
  type SharedValue,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { applyProfile, availableProfiles } from '@/domain/profile';
import { errorCodeOf, errorKey } from '@/i18n/errors';
import { paseoDataRuntime } from '@/paseo/data-runtime';
import { providerOf, providersForHost, useActiveConfig, useApp } from '@/store/app';
import { radius, spring, type, useTheme } from '@/theme';
import type { AgentConfig, AgentLaunch, Option, ProviderQuota, QuotaDisplay } from '@/types';
import { haptic } from '@/ui/haptics';
import { SheetPortal, SheetSection } from '@/ui/Sheet';
import { SheetRow } from '@/ui/SheetRow';
import { Tap } from '@/ui/Tap';
import { toast } from '@/ui/Toast';
import { resolveModeVisuals } from './mode-icons';
import { backTarget, pageFallback, type Page } from './model-sheet-pages';
import { ProviderIcon } from './ProviderIcon';
import { QuotaCard } from './Quota';
import { hasQuotaWindows } from './usage';
import { ThinkingSlider } from './ThinkingSlider';

type Props = { visible: boolean; onClose: () => void };
type ProfileRow = ReturnType<typeof availableProfiles>[number];

const FEATURED_MODEL_LIMIT = 4;

/** Page content starts below the handle. */
const HANDLE_H = 20;
/** Extend the surface below the screen to cover bounce and drag resistance. */
const SURFACE_OVERSCAN = 64;

// Page timing measured frame by frame from a Claude recording.
// Forward slides the old page left and the new one in from the right. Back reverses direction.
/** Fade and slide the old page away in about 80 ms. */
const OUT_FADE = { duration: 80, easing: Easing.out(Easing.quad) };
const OUT_SHIFT = { duration: 160, easing: Easing.out(Easing.cubic) };
/** Bring in the new page from the opposite side after a short delay. */
const IN_DELAY = 45;
const IN_FADE = { duration: 170, easing: Easing.out(Easing.cubic) };
const IN_SHIFT = { duration: 300, easing: Easing.bezier(0.2, 0.9, 0.1, 1) };
/** Horizontal travel in dp. */
const SHIFT_DISTANCE = 24;
/** Page order determines navigation direction. */
const PAGE_ORDER: Record<Page, number> = { provider: 0, profiles: 1, config: 2, moreModels: 3 };
/** Critically damped height spring settles in ~240 ms and preserves velocity when retargeted. */
const HEIGHT_SPRING = { stiffness: 430, damping: 41.5, mass: 1, overshootClamping: true } as const;
/** Emphasized deceleration on open. */
const OPEN_TIMING = { duration: 300, easing: Easing.bezier(0.05, 0.7, 0.1, 1) };
const OPEN_SCRIM = { duration: 240, easing: Easing.out(Easing.cubic) };

function selectFeaturedModels(models: Option[], selectedId: string): Option[] {
  if (models.length <= FEATURED_MODEL_LIMIT) return models;
  const head = models.slice(0, FEATURED_MODEL_LIMIT);
  if (head.some((m) => m.id === selectedId)) return head;
  const selected = models.find((m) => m.id === selectedId);
  return selected ? [...models.slice(0, FEATURED_MODEL_LIMIT - 1), selected] : head;
}

/**
 * Claude-style sheet for provider selection, presets, model and permission settings, and more models.
 *
 * To keep transitions smooth:
 * - Render and measure available pages on open. Hidden pages are transparent and ignore touches,
 *   so the UI thread starts transitions without waiting for React or layout.
 * - Reveal surfaceH of a fixed-height surface via translateY to avoid reflow.
 *   Pages follow its top edge and crossfade from the right on forward and left on back.
 * - A critically damped spring preserves velocity when provider changes trigger remeasurement.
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

/** Stable callback invokes the latest implementation without invalidating memoized pages. */
function useStableCallback<A extends unknown[], R>(fn: (...args: A) => R): (...args: A) => R {
  const ref = useRef(fn);
  useLayoutEffect(() => {
    ref.current = fn;
  });
  return useCallback((...args: A) => ref.current(...args), []);
}

type PageAnim = {
  opacity: SharedValue<number>;
  /** Horizontal offset in dp, zero at rest. */
  shift: SharedValue<number>;
  height: SharedValue<number>;
};

function usePageAnim(initiallyVisible: boolean): PageAnim {
  const opacity = useSharedValue(initiallyVisible ? 1 : 0);
  const shift = useSharedValue(0);
  const height = useSharedValue(0);
  return useMemo(() => ({ opacity, shift, height }), [opacity, shift, height]);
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
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const { height: windowH } = useWindowDimensions();
  const { config, locked } = useActiveConfig();
  const activeId = useApp((s) => s.activeId);
  const hostId = useApp((s) => s.hostId);
  const providers = providersForHost(hostId);
  const profiles = useApp((s) => s.profilesByHost[hostId]);
  const rows = useMemo(() => locked ? [] : availableProfiles(providers, profiles), [locked, providers, profiles]);
  const quotas = useApp((s) => s.quotaByHost[hostId]);
  const quotaDisplay = useApp((s) => s.settings.quotaDisplay);
  const setDraft = useApp((s) => s.setDraftConfig);
  const setConv = useApp((s) => s.setConversationConfig);
  const provider = providerOf(config.provider, hostId);

  // Prefer the current provider and fall back to the sole quota if available.
  const providerQuotas = quotas?.filter((quota) => quota.providerId === provider.id || quotas.length === 1);
  const quota = providerQuotas?.find(hasQuotaWindows);

  const maxH = Math.round(windowH * 0.88);
  const pageMaxH = maxH - HANDLE_H;
  const hasProfiles = rows.length > 0;
  const hasProviderPage = !locked && providers.length > 0;
  const canChooseProvider = hasProviderPage && (providers.length > 1 || hasProfiles);
  const hasMoreModels = provider.models.length > FEATURED_MODEL_LIMIT;

  const [page, setPage] = useState<Page>(initialPage);
  const pageRef = useRef<Page>(initialPage);

  // Refresh on open. The runtime queries the daemon at most once per minute.
  useEffect(() => {
    if (!hostId) return;
    void paseoDataRuntime.loadProviderQuota(hostId).catch(() => undefined);
    void paseoDataRuntime.loadProfiles(hostId);
  }, [hostId]);

  const providerAnim = usePageAnim(initialPage === 'provider');
  const profilesAnim = usePageAnim(false);
  const configAnim = usePageAnim(initialPage === 'config');
  const moreAnim = usePageAnim(false);
  const animations: Record<Page, PageAnim> = { provider: providerAnim, profiles: profilesAnim, config: configAnim, moreModels: moreAnim };

  const scrimSV = useSharedValue(0);
  const dismissY = useSharedValue(windowH);
  const surfaceH = useSharedValue(0);
  const openedRef = useRef(false);

  const navigateTo = useStableCallback((next: Page) => {
    const prev = pageRef.current;
    if (next === prev) return;
    pageRef.current = next;
    const out = animations[prev];
    const inc = animations[next];

    // Fade out quickly and retreat slightly.
    const forward = PAGE_ORDER[next] > PAGE_ORDER[prev];
    const dir = forward ? 1 : -1;

    // Fade out quickly and slide away from the incoming page.
    out.opacity.set(withTiming(0, OUT_FADE));
    out.shift.set(withTiming(-dir * SHIFT_DISTANCE, OUT_SHIFT));

    // Slide in from the destination side, resuming in place if interrupted mid-fade.
    if (inc.opacity.get() < 0.05) inc.shift.set(dir * SHIFT_DISTANCE);
    inc.opacity.set(withDelay(IN_DELAY, withTiming(1, IN_FADE)));
    inc.shift.set(withDelay(IN_DELAY, withTiming(0, IN_SHIFT)));

    const h = inc.height.get();
    if (h > 0) surfaceH.set(withSpring(h + HANDLE_H, HEIGHT_SPRING));

    // Transfer touch ownership via pointerEvents once the UI animation has started.
    setPage(next);
  });

  const handleBack = useStableCallback(() => {
    const target = backTarget(pageRef.current, canChooseProvider);
    if (target) navigateTo(target);
    else onClose();
  });

  useEffect(() => {
    backActionRef.current = handleBack;
  }, [backActionRef, handleBack]);

  useEffect(() => {
    const target = pageFallback(pageRef.current, { hasProviderPage, hasProfiles, hasMoreModels });
    if (target) navigateTo(target);
  }, [hasProviderPage, hasProfiles, hasMoreModels, navigateTo]);

  useEffect(() => {
    if (visible) {
      if (openedRef.current) {
        cancelAnimation(dismissY);
        dismissY.set(withSpring(0, spring.sheet));
        scrimSV.set(withTiming(1, OPEN_SCRIM));
      }
      return;
    }
    cancelAnimation(dismissY);
    const h = surfaceH.get() || 500;
    const cur = Math.max(0, dismissY.get());
    const dur = Math.max(90, Math.round((1 - Math.min(1, cur / h)) * 190));
    scrimSV.set(withTiming(0, { duration: dur, easing: Easing.out(Easing.quad) }));
    dismissY.set(
      withTiming(h + 24, { duration: dur, easing: Easing.bezier(0.3, 0, 0.8, 0.15) }, (fin) => {
        if (fin) runOnJS(onUnmounted)();
      }),
    );
  }, [visible, dismissY, scrimSV, surfaceH, onUnmounted]);

  const handleMeasured = useStableCallback((p: Page, h: number) => {
    const anim = animations[p];
    if (anim.height.get() === h) return;
    anim.height.set(h);
    if (p !== pageRef.current) return;
    if (!openedRef.current) {
      // Position the surface before sliding the sheet up from below on first open.
      openedRef.current = true;
      surfaceH.set(h + HANDLE_H);
      if (visible) {
        dismissY.set(h + HANDLE_H + 24);
        dismissY.set(withTiming(0, OPEN_TIMING));
        scrimSV.set(withTiming(1, OPEN_SCRIM));
      }
      return;
    }
    surfaceH.set(withSpring(h + HANDLE_H, HEIGHT_SPRING));
  });

  const scrimStyle = useAnimatedStyle(() => {
    const h = surfaceH.get();
    const dragFade = h > 0 ? interpolate(dismissY.get(), [0, h], [1, 0], 'clamp') : 1;
    return { opacity: scrimSV.get() * dragFade };
  });

  const dismissStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: Math.max(dismissY.get(), -16) }],
  }));

  const surfaceStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: maxH - surfaceH.get() }],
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
          const h = surfaceH.get();
          if ((h > 0 && dismissY.get() > h * 0.25) || e.velocityY > 650) {
            runOnJS(onClose)();
          } else {
            dismissY.set(withSpring(0, spring.sheet));
          }
        }),
    [visible, dismissY, surfaceH, onClose],
  );
  const handlePan = useMemo(() => buildPan(true), [buildPan]);

  const update = useStableCallback((patch: Partial<AgentConfig>, launch?: AgentLaunch) => {
    if (activeId) {
      setConv(activeId, patch);
      void paseoDataRuntime.updateConfiguration(activeId, patch).catch((error: unknown) => {
        const code = errorCodeOf(error);
        toast(code ? t(errorKey(code)) : t('model.updateFailed'));
      });
    } else {
      setDraft(patch, launch);
      void paseoDataRuntime.persistConfig(hostId, useApp.getState().draftConfig).catch(() => toast(t('model.defaultSaveFailed')));
    }
  });

  const selectModel = useStableCallback((modelId: string) => {
    const modelThinking = provider.thinkingByModel?.[modelId] ?? provider.thinking;
    const thinkingId = modelThinking.some((option) => option.id === config.thinkingId)
      ? config.thinkingId
      : provider.defaultThinkingByModel?.[modelId] ?? modelThinking[0]?.id ?? '';
    update({ modelId, thinkingId });
  });

  const pickProvider = useStableCallback((id: string) => {
    if (id !== config.provider) update({ provider: id });
    navigateTo('config');
  });

  const pickProfile = useStableCallback(({ provider, profile }: ProfileRow) => {
    if (locked) return;
    const result = applyProfile(provider, profile);
    const next = result.config;
    const previous = useApp.getState().draftLaunch;
    if (next.provider !== config.provider || next.modelId !== config.modelId || next.modeId !== config.modeId
      || next.thinkingId !== config.thinkingId || result.launch?.systemPrompt !== previous?.systemPrompt
      || JSON.stringify(result.launch?.options) !== JSON.stringify(previous?.options)) {
      haptic.selection();
    }
    update(result.config, result.launch);
    if (result.fallback) toast(t('model.profileFallback'));
    onClose();
  });

  const pickFromMore = useStableCallback((id: string) => {
    selectModel(id);
    navigateTo('config');
  });

  const openProfiles = useStableCallback(() => navigateTo('profiles'));
  const openMore = useStableCallback(() => navigateTo('moreModels'));
  const setThinking = useStableCallback((thinkingId: string) => update({ thinkingId }));
  const setMode = useStableCallback((modeId: string) => update({ modeId }));

  const layerProps = { pageMaxH, surfaceH, buildPan, onLeftPress: handleBack, onMeasured: handleMeasured };

  return (
    <View style={StyleSheet.absoluteFill} pointerEvents={visible ? 'auto' : 'none'}>
      <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: c.sheetScrim }, scrimStyle]}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel={t('sheet.close')} />
      </Animated.View>

      <Animated.View style={[StyleSheet.absoluteFill, dismissStyle]} pointerEvents="box-none">
        <Animated.View
          style={[styles.surface, { height: maxH + SURFACE_OVERSCAN, backgroundColor: c.surface }, surfaceStyle]}
        >
          <GestureDetector gesture={handlePan}>
            <View style={styles.handleWrap}>
              <View style={[styles.handle, { backgroundColor: c.borderStrong }]} />
            </View>
          </GestureDetector>
        </Animated.View>

        {hasProviderPage ? (
          <PageLayer
            {...layerProps}
            page="provider"
            anim={providerAnim}
            active={page === 'provider'}
            title={t('model.chooseProvider')}
            canBack={false}
            scrollable={providers.length + Number(hasProfiles) > 6}
            bottomInset={insets.bottom}
          >
            <ProviderPageBody
              providers={providers}
              profileCount={rows.length}
              selectedId={config.provider}
              onPick={pickProvider}
              onOpenProfiles={openProfiles}
            />
          </PageLayer>
        ) : null}

        {hasProfiles ? (
          <PageLayer
            {...layerProps}
            page="profiles"
            anim={profilesAnim}
            active={page === 'profiles'}
            title={t('model.profiles')}
            canBack
            scrollable
            bottomInset={insets.bottom}
          >
            <ProfilesBody profiles={rows} onPick={pickProfile} />
          </PageLayer>
        ) : null}

        <PageLayer
          {...layerProps}
          page="config"
          anim={configAnim}
          active={page === 'config'}
          title={provider.name || t('model.title')}
          canBack={canChooseProvider}
          scrollable={!!quota || provider.modes.length > 3}
          bottomInset={insets.bottom}
        >
          <ConfigPageBody
            config={config}
            hostId={hostId}
            quota={quota}
            quotaDisplay={quotaDisplay}
            onSelectModel={selectModel}
            onOpenMore={openMore}
            onThinking={setThinking}
            onMode={setMode}
          />
        </PageLayer>

        {hasMoreModels ? (
          <PageLayer
            {...layerProps}
            page="moreModels"
            anim={moreAnim}
            active={page === 'moreModels'}
            title={t('model.moreModels')}
            canBack
            scrollable
            bottomInset={insets.bottom}
          >
            <MoreModelsBody models={provider.models} selectedId={config.modelId} onPick={pickFromMore} />
          </PageLayer>
        ) : null}
      </Animated.View>
    </View>
  );
}

function PageLayer({
  page,
  anim,
  active,
  title,
  canBack,
  scrollable,
  bottomInset,
  pageMaxH,
  surfaceH,
  buildPan,
  onLeftPress,
  onMeasured,
  children,
}: {
  page: Page;
  anim: PageAnim;
  active: boolean;
  title: string;
  canBack: boolean;
  scrollable: boolean;
  bottomInset: number;
  pageMaxH: number;
  surfaceH: SharedValue<number>;
  buildPan: (enabled: boolean) => ReturnType<typeof Gesture.Pan>;
  onLeftPress: () => void;
  onMeasured: (page: Page, height: number) => void;
  children: ReactNode;
}) {
  const { t } = useTranslation();
  const { c } = useTheme();
  const { opacity, shift, height } = anim;

  const bodyPan = useMemo(() => buildPan(!scrollable), [buildPan, scrollable]);
  const headerPan = useMemo(() => buildPan(scrollable), [buildPan, scrollable]);

  // Keep pages anchored below the handle as the surface height changes.
  const style = useAnimatedStyle(() => ({
    opacity: opacity.get(),
    transform: [{ translateY: height.get() + HANDLE_H - surfaceH.get() }, { translateX: shift.get() }],
  }));

  const handleLayout = (e: LayoutChangeEvent) => {
    const h = Math.round(e.nativeEvent.layout.height);
    if (h > 0) onMeasured(page, h);
  };

  return (
    <GestureDetector gesture={bodyPan}>
      <Animated.View
        onLayout={handleLayout}
        pointerEvents={active ? 'auto' : 'none'}
        importantForAccessibility={active ? 'auto' : 'no-hide-descendants'}
        accessibilityElementsHidden={!active}
        style={[styles.page, { maxHeight: pageMaxH, zIndex: active ? 2 : 1 }, style]}
      >
        <GestureDetector gesture={headerPan}>
          <View style={styles.titleRow}>
            <View style={styles.leftBtnWrap}>
              <Tap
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
        </GestureDetector>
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
    </GestureDetector>
  );
}

const ProviderPageBody = memo(function ProviderPageBody({
  providers,
  profileCount,
  selectedId,
  onPick,
  onOpenProfiles,
}: {
  providers: ReturnType<typeof providersForHost>;
  profileCount: number;
  selectedId: string;
  onPick: (id: string) => void;
  onOpenProfiles: () => void;
}) {
  const { t } = useTranslation();
  const { c } = useTheme();
  return (
    <>
      {profileCount > 0 ? (
        <>
          <SheetRow
            icon={SlidersHorizontal}
            label={t('model.profiles')}
            description={t('model.profileCount', { count: profileCount })}
            trailing={<ChevronRight size={18} color={c.textTertiary} />}
            onPress={onOpenProfiles}
          />
          <View style={[styles.divider, { backgroundColor: c.border }]} />
        </>
      ) : null}
      <SheetSection>
        {providers.map((p) => (
          <SheetRow
            key={p.id}
            leading={<ProviderIcon provider={p} size={20} color={c.textSecondary} />}
            label={p.name}
            description={t('model.available', { count: p.models.length })}
            selected={p.id === selectedId}
            haptics="selection"
            onPress={() => onPick(p.id)}
          />
        ))}
      </SheetSection>
    </>
  );
});

const ProfilesBody = memo(function ProfilesBody({
  profiles,
  onPick,
}: {
  profiles: ProfileRow[];
  onPick: (row: ProfileRow) => void;
}) {
  const { c } = useTheme();
  return (
    <View>
      {profiles.map((row) => (
        <SheetRow
          key={row.profile.id}
          leading={<ProviderIcon provider={row.provider} size={20} color={c.textSecondary} />}
          label={row.profile.name}
          description={`${row.provider.name} · ${row.model}`}
          onPress={() => onPick(row)}
        />
      ))}
    </View>
  );
});

const ConfigPageBody = memo(function ConfigPageBody({
  config,
  hostId,
  quota,
  quotaDisplay,
  onSelectModel,
  onOpenMore,
  onThinking,
  onMode,
}: {
  config: AgentConfig;
  hostId: string;
  quota?: ProviderQuota;
  quotaDisplay: QuotaDisplay;
  onSelectModel: (id: string) => void;
  onOpenMore: () => void;
  onThinking: (id: string) => void;
  onMode: (id: string) => void;
}) {
  const { t } = useTranslation();
  const { c, scheme } = useTheme();
  const provider = providerOf(config.provider, hostId);
  const thinkingOptions = provider.thinkingByModel?.[config.modelId] ?? provider.thinking;
  const featuredModels = selectFeaturedModels(provider.models, config.modelId);
  const hasMoreModels = provider.models.length > FEATURED_MODEL_LIMIT;

  return (
    <>
      {quota ? <QuotaCard quota={quota} compact display={quotaDisplay} /> : null}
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
                haptics="selection"
                onPress={() => onSelectModel(m.id)}
              />
            ))}
            {hasMoreModels ? (
              <SheetRow
                label={t('model.moreModels')}
                trailing={<ChevronRight size={18} color={c.textTertiary} />}
                onPress={onOpenMore}
              />
            ) : null}
          </>
        )}
      </SheetSection>

      {thinkingOptions.length > 1 ? (
        <SheetSection label={t('model.thinking')}>
          <ThinkingSlider options={thinkingOptions} value={config.thinkingId} onChange={onThinking} />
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
                haptics="selection"
                onPress={() => onMode(m.id)}
              />
            );
          })}
        </SheetSection>
      ) : null}
    </>
  );
});

const MoreModelsBody = memo(function MoreModelsBody({
  models,
  selectedId,
  onPick,
}: {
  models: Option[];
  selectedId: string;
  onPick: (id: string) => void;
}) {
  return (
    <View>
      {models.map((m) => (
        <SheetRow
          key={m.id}
          label={m.name}
          description={m.description}
          selected={m.id === selectedId}
          haptics="selection"
          onPress={() => onPick(m.id)}
        />
      ))}
    </View>
  );
});

const styles = StyleSheet.create({
  divider: { height: StyleSheet.hairlineWidth, marginVertical: 8, marginHorizontal: 12 },
  surface: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: -SURFACE_OVERSCAN,
    borderTopLeftRadius: radius.xl + 6,
    borderTopRightRadius: radius.xl + 6,
  },
  handleWrap: { height: HANDLE_H, alignItems: 'center', paddingTop: 8 },
  handle: { width: 36, height: 4.5, borderRadius: 3 },
  page: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
  },
  titleRow: { justifyContent: 'center', minHeight: 34, marginHorizontal: 16, marginBottom: 10 },
  leftBtnWrap: { position: 'absolute', left: -6, zIndex: 1 },
  leftBtn: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center' },
  title: { ...type.title, fontWeight: '600', textAlign: 'center', paddingHorizontal: 36 },
  body: { flexGrow: 0, flexShrink: 1 },
  bodyContent: { paddingHorizontal: 16 },
  empty: { paddingVertical: 12, paddingHorizontal: 4 },
});
