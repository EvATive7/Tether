import { Layers } from 'lucide-react-native';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { type LayoutChangeEvent, StyleSheet, Text } from 'react-native';
import { useTranslation } from 'react-i18next';
import { ScrollView } from 'react-native-gesture-handler';
import Animated, {
  Easing,
  Extrapolation,
  interpolate,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';

import { errorCodeOf, errorKey } from '@/i18n/errors';
import { paseoDataRuntime } from '@/paseo/data-runtime';
import { providerOf, providersForHost, useActiveConfig, useApp } from '@/store/app';
import { type, useTheme } from '@/theme';
import type { AgentConfig } from '@/types';
import { Sheet, SheetSection } from '@/ui/Sheet';
import { SheetRow } from '@/ui/SheetRow';
import { toast } from '@/ui/Toast';
import { resolveModeVisuals } from './mode-icons';
import { ThinkingSlider } from './ThinkingSlider';

type Props = { visible: boolean; onClose: () => void };
type Page = 'provider' | 'config';

/** 换页与高度伸缩共用一条曲线，横推和弹层上沿同步到位。 */
const PAGE_TIMING = { duration: 300, easing: Easing.bezier(0.2, 0, 0, 1) };

/**
 * 两屏模型与权限选择器：
 * - 第一屏（provider）：选择 Provider（选中后滑入第二屏）
 * - 第二屏（config）：同屏选择模型（限高内滑）、思考强度、权限模式；对话开始后只显示此屏、没有返回按钮
 */
export function ModelSheet({ visible, onClose }: Props) {
  const { t } = useTranslation();
  const { c, scheme } = useTheme();
  const { config, locked } = useActiveConfig();
  const activeId = useApp((s) => s.activeId);
  const hostId = useApp((s) => s.hostId);
  const providers = providersForHost(hostId);
  const setDraft = useApp((s) => s.setDraftConfig);
  const setConv = useApp((s) => s.setConversationConfig);
  const provider = providerOf(config.provider, hostId);

  const [page, setPage] = useState<Page>('config');
  const [stageReady, setStageReady] = useState(false);
  const [wasVisible, setWasVisible] = useState(visible);
  if (visible !== wasVisible) {
    setWasVisible(visible);
    if (visible) {
      setPage(!locked && !config.provider && providers.length > 0 ? 'provider' : 'config');
    } else {
      setStageReady(false);
    }
  }

  const activePage: Page = locked ? 'config' : page;

  // 两屏切换：两页同时挂载，进入页从右侧推入、离开页向左退出并淡出；容器高度跟着目标页
  // 的实际高度同步过渡，弹层上沿随之平滑伸缩。首次打开时直接定位，不做动画。
  const progress = useSharedValue(activePage === 'config' ? 1 : 0);
  const stageH = useSharedValue(-1);
  const stageW = useSharedValue(0);
  const heights = useRef<Record<Page, number>>({ provider: 0, config: 0 });
  const measuredOnce = useRef(false);
  const targetHeightRef = useRef(-1);
  const providerChangedRef = useRef(false);
  const pendingPageAnimRef = useRef<Page | null>(null);
  const activeRef = useRef(activePage);
  useLayoutEffect(() => {
    activeRef.current = activePage;
  }, [activePage]);
  const prevPage = useRef(activePage);

  useEffect(() => {
    if (!visible) {
      measuredOnce.current = false;
      targetHeightRef.current = -1;
      providerChangedRef.current = false;
      pendingPageAnimRef.current = null;
      stageH.set(-1);
      return;
    }
    const target = activePage === 'config' ? 1 : 0;
    if (prevPage.current === activePage || !measuredOnce.current) {
      progress.set(target);
    } else if (providerChangedRef.current) {
      // 切换了 provider（如切到模型较多的 Pi）：等新内容完成布局拿到真实高度后，横推与高度同步启动
      providerChangedRef.current = false;
      pendingPageAnimRef.current = activePage;
    } else {
      pendingPageAnimRef.current = null;
      progress.set(withTiming(target, PAGE_TIMING));
      const h = heights.current[activePage];
      if (h > 0 && Math.abs(h - targetHeightRef.current) >= 1) {
        targetHeightRef.current = h;
        stageH.set(withTiming(h, PAGE_TIMING));
      }
    }
    prevPage.current = activePage;
  }, [visible, activePage, progress, stageH]);

  const handlePageLayout = (page: Page, e: LayoutChangeEvent) => {
    const h = Math.round(e.nativeEvent.layout.height);
    heights.current[page] = h;
    if (page !== activeRef.current) return;
    if (!measuredOnce.current) {
      measuredOnce.current = true;
      targetHeightRef.current = h;
      stageH.set(h);
      setStageReady(true);
    } else if (pendingPageAnimRef.current === page) {
      pendingPageAnimRef.current = null;
      targetHeightRef.current = h;
      progress.set(withTiming(page === 'config' ? 1 : 0, PAGE_TIMING));
      stageH.set(withTiming(h, PAGE_TIMING));
    } else if (Math.abs(h - targetHeightRef.current) >= 1) {
      // 当前页内容变化（切换模型后选项增减）一次性平滑伸缩，避免重复打断重算
      targetHeightRef.current = h;
      stageH.set(withTiming(h, PAGE_TIMING));
    }
  };

  const stageStyle = useAnimatedStyle(() => (stageH.get() >= 0 ? { height: stageH.get() } : {}));
  const providerStyle = useAnimatedStyle(() => ({
    opacity: interpolate(progress.get(), [0, 0.7], [1, 0], Extrapolation.CLAMP),
    transform: [{ translateX: -progress.get() * stageW.get() * 0.28 }],
  }));
  const configStyle = useAnimatedStyle(() => ({
    opacity: interpolate(progress.get(), [0.1, 0.8], [0, 1], Extrapolation.CLAMP),
    transform: [{ translateX: (1 - progress.get()) * stageW.get() }],
  }));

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

  const thinkingOptions = provider.thinkingByModel?.[config.modelId] ?? provider.thinking;
  const title = activePage === 'provider' ? t('model.chooseProvider') : provider.name || t('model.title');

  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title={title}
      onBack={activePage === 'config' && !locked ? () => setPage('provider') : undefined}
      disableBodyPan={activePage === 'config' && provider.models.length > 3}
    >
      <Animated.View
        style={[styles.stage, stageStyle]}
        onLayout={(e) => stageW.set(e.nativeEvent.layout.width)}
      >
        {locked ? null : (
          <Animated.View
            style={[stageReady || activePage !== 'provider' ? styles.overlay : null, providerStyle]}
            pointerEvents={activePage === 'provider' ? 'auto' : 'none'}
            importantForAccessibility={activePage === 'provider' ? 'auto' : 'no-hide-descendants'}
            onLayout={(e) => handlePageLayout('provider', e)}
          >
            <SheetSection>
              {providers.map((p) => (
                <SheetRow
                  key={p.id}
                  icon={Layers}
                  label={p.name}
                  description={t('model.available', { count: p.models.length })}
                  selected={p.id === config.provider}
                  onPress={() => {
                    if (p.id !== config.provider) {
                      providerChangedRef.current = true;
                      update({ provider: p.id });
                    }
                    setPage('config');
                  }}
                />
              ))}
            </SheetSection>
          </Animated.View>
        )}
        <Animated.View
          style={[stageReady || activePage !== 'config' ? styles.overlay : null, configStyle]}
          pointerEvents={activePage === 'config' ? 'auto' : 'none'}
          importantForAccessibility={activePage === 'config' ? 'auto' : 'no-hide-descendants'}
          onLayout={(e) => handlePageLayout('config', e)}
        >
          <SheetSection label={t('model.models')}>
            {provider.models.length === 0 ? (
              <Text style={[type.bodySmall, styles.empty, { color: c.textTertiary }]}>{t('model.noModels')}</Text>
            ) : (
              <ScrollView
                style={styles.modelListWrap}
                nestedScrollEnabled
                removeClippedSubviews
                keyboardShouldPersistTaps="handled"
                showsVerticalScrollIndicator
              >
                {provider.models.map((m) => (
                  <SheetRow
                    key={m.id}
                    label={m.name}
                    description={m.description}
                    selected={m.id === config.modelId}
                    onPress={() => {
                      const modelThinking = provider.thinkingByModel?.[m.id] ?? provider.thinking;
                      const thinkingId = modelThinking.some((option) => option.id === config.thinkingId)
                        ? config.thinkingId
                        : provider.defaultThinkingByModel?.[m.id] ?? modelThinking[0]?.id ?? '';
                      update({ modelId: m.id, thinkingId });
                    }}
                  />
                ))}
              </ScrollView>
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
        </Animated.View>
      </Animated.View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  stage: { overflow: 'hidden' },
  modelListWrap: { maxHeight: 220 },
  empty: { paddingVertical: 12, paddingHorizontal: 4 },
  overlay: { position: 'absolute', top: 0, left: 0, right: 0 },
});
