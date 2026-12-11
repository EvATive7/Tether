import { Layers, Lock } from 'lucide-react-native';
import { useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { ScrollView } from 'react-native-gesture-handler';
import Animated, {
  cancelAnimation,
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';

import { errorCodeOf, errorKey } from '@/i18n/errors';
import { paseoDataRuntime } from '@/paseo/data-runtime';
import { providerOf, providersForHost, useActiveConfig, useApp } from '@/store/app';
import { radius, type, useTheme } from '@/theme';
import type { AgentConfig } from '@/types';
import { Sheet, SheetSection } from '@/ui/Sheet';
import { SheetRow } from '@/ui/SheetRow';
import { Tap } from '@/ui/Tap';
import { toast } from '@/ui/Toast';

type Props = { visible: boolean; onClose: () => void };
type Page = 'provider' | 'config';

/**
 * 两屏模型与权限选择器：
 * - 第一屏（provider）：选择 Provider（选中后滑入第二屏）
 * - 第二屏（config）：同屏选择模型（限高内滑）、思考强度、权限模式；对话开始后锁定在此屏，无法返回切换 Provider
 */
export function ModelSheet({ visible, onClose }: Props) {
  const { t } = useTranslation();
  const { c } = useTheme();
  const { config, locked } = useActiveConfig();
  const activeId = useApp((s) => s.activeId);
  const hostId = useApp((s) => s.hostId);
  const providers = providersForHost(hostId);
  const setDraft = useApp((s) => s.setDraftConfig);
  const setConv = useApp((s) => s.setConversationConfig);
  const provider = providerOf(config.provider, hostId);

  const [page, setPage] = useState<Page>('config');
  const [wasVisible, setWasVisible] = useState(visible);
  if (visible !== wasVisible) {
    setWasVisible(visible);
    if (visible) {
      setPage(!locked && !config.provider && providers.length > 0 ? 'provider' : 'config');
    }
  }

  const activePage: Page = locked ? 'config' : page;

  // 两屏切换平滑过渡动画（首次打开弹层时不横滑，仅在两屏之间切换时触发）
  const slideX = useSharedValue(0);
  const fade = useSharedValue(1);
  const prevStateRef = useRef<{ visible: boolean; page: Page }>({ visible: false, page: activePage });

  useEffect(() => {
    const prev = prevStateRef.current;
    prevStateRef.current = { visible, page: activePage };
    if (!visible || !prev.visible || prev.page === activePage) {
      cancelAnimation(slideX);
      cancelAnimation(fade);
      slideX.set(0);
      fade.set(1);
      return;
    }
    const dir = activePage === 'config' ? 1 : -1;
    cancelAnimation(slideX);
    cancelAnimation(fade);
    slideX.set(dir * 32);
    fade.set(0.2);
    slideX.set(withTiming(0, { duration: 210, easing: Easing.out(Easing.cubic) }));
    fade.set(withTiming(1, { duration: 180, easing: Easing.out(Easing.cubic) }));
  }, [visible, activePage, slideX, fade]);

  const pageAnimStyle = useAnimatedStyle(() => ({
    opacity: fade.get(),
    transform: [{ translateX: slideX.get() }],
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
      <View style={styles.stage}>
        <Animated.View style={pageAnimStyle}>
          {activePage === 'provider' ? (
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
                    setPage('config');
                  }}
                />
              ))}
            </SheetSection>
          ) : (
            <>
              {locked ? (
                <View style={[styles.locked, { backgroundColor: c.elevated }]}>
                  <Lock size={13} color={c.textTertiary} />
                  <Text style={[type.caption, { color: c.textSecondary }]}>{t('model.locked')}</Text>
                </View>
              ) : null}

              <SheetSection label={t('model.models')}>
                {provider.models.length === 0 ? (
                  <Text style={[type.bodySmall, styles.empty, { color: c.textTertiary }]}>{t('model.noModels')}</Text>
                ) : (
                  <ScrollView
                    style={styles.modelListWrap}
                    nestedScrollEnabled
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
                  <View style={styles.chips}>
                    {thinkingOptions.map((t) => {
                      const on = t.id === config.thinkingId;
                      return (
                        <Tap
                          key={t.id}
                          haptics="tap"
                          onPress={() => update({ thinkingId: t.id })}
                          style={[styles.chip, { backgroundColor: on ? c.ink : c.elevated }]}
                        >
                          <Text style={[type.bodySmall, { color: on ? c.onInk : c.text, fontWeight: '600' }]}>
                            {t.name}
                          </Text>
                        </Tap>
                      );
                    })}
                  </View>
                </SheetSection>
              ) : null}

              {provider.modes.length > 1 ? (
                <SheetSection label={t('model.permissionMode')}>
                  {provider.modes.map((m) => (
                    <SheetRow
                      key={m.id}
                      label={m.name}
                      description={m.description}
                      selected={m.id === config.modeId}
                      onPress={() => update({ modeId: m.id })}
                    />
                  ))}
                </SheetSection>
              ) : null}
            </>
          )}
        </Animated.View>
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  stage: { overflow: 'hidden' },
  modelListWrap: { maxHeight: 220 },
  empty: { paddingVertical: 12, paddingHorizontal: 4 },
  locked: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    alignSelf: 'center',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: radius.pill,
    marginBottom: 4,
  },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingHorizontal: 4, paddingBottom: 4 },
  chip: { paddingHorizontal: 16, height: 36, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center' },
});
