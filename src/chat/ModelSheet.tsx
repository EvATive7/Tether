import { Lock } from 'lucide-react-native';
import { useLayoutEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';

import { providerOf, providersForHost, useActiveConfig, useApp } from '@/store/app';
import { paseoDataRuntime } from '@/paseo/data-runtime';
import type { AgentConfig } from '@/types';
import { radius, type, useTheme } from '@/theme';
import { Sheet, SheetSection } from '@/ui/Sheet';
import { SheetRow } from '@/ui/SheetRow';
import { Tap } from '@/ui/Tap';
import { toast } from '@/ui/Toast';

type Props = { visible: boolean; onClose: () => void };

/** 模型、思考强度、权限模式。对话开始后 provider 锁定，只能换模型。 */
export function ModelSheet({ visible, onClose }: Props) {
  const { c } = useTheme();
  const { config, locked } = useActiveConfig();
  const activeId = useApp((s) => s.activeId);
  const hostId = useApp((s) => s.hostId);
  const providers = providersForHost(hostId);
  const setDraft = useApp((s) => s.setDraftConfig);
  const setConv = useApp((s) => s.setConversationConfig);
  const provider = providerOf(config.provider, hostId);

  const update = (patch: Partial<AgentConfig>) => {
    if (activeId) {
      setConv(activeId, patch);
      void paseoDataRuntime.updateConfiguration(activeId, patch).catch((error: unknown) => {
        toast(error instanceof Error ? error.message : '配置更新失败');
      });
    } else {
      setDraft(patch);
      void paseoDataRuntime.persistConfig(hostId, useApp.getState().draftConfig).catch(() => toast('默认配置保存失败'));
    }
  };

  const thinkingOptions = provider.thinkingByModel?.[config.modelId] ?? provider.thinking;

  return (
    <Sheet visible={visible} onClose={onClose}>
      {locked ? (
        <View style={[styles.locked, { backgroundColor: c.elevated }]}>
          <Lock size={14} color={c.textTertiary} />
          <Text style={[type.caption, { color: c.textSecondary }]}>{provider.name} · 对话开始后不能更换 Provider</Text>
        </View>
      ) : (
        <Segmented
          options={providers.map((p) => ({ id: p.id, label: p.name }))}
          value={config.provider}
          onChange={(id) => update({ provider: id as AgentConfig['provider'] })}
        />
      )}

      <SheetSection label="模型">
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
              onClose();
            }}
          />
        ))}
      </SheetSection>

      {thinkingOptions.length > 1 ? (
        <SheetSection label="思考强度">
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
                  <Text style={[type.bodySmall, { color: on ? c.onInk : c.text, fontWeight: '600' }]}>{t.name}</Text>
                </Tap>
              );
            })}
          </View>
        </SheetSection>
      ) : null}

      {provider.modes.length > 1 ? (
        <SheetSection label="权限模式">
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
    </Sheet>
  );
}

function Segmented({ options, value, onChange }: { options: { id: string; label: string }[]; value: string; onChange: (id: string) => void }) {
  const { c } = useTheme();
  const [w, setW] = useState(0);
  const idx = Math.max(0, options.findIndex((o) => o.id === value));
  const segW = w ? (w - 6) / options.length : 0;
  const x = useSharedValue(0);
  // 首次量到宽度时直接就位，之后切换用无回弹平滑过渡
  const placed = useRef(false);
  useLayoutEffect(() => {
    if (!segW) return;
    const to = 3 + idx * segW;
    if (placed.current) {
      x.set(withTiming(to, { duration: 170, easing: Easing.out(Easing.cubic) }));
    } else {
      placed.current = true;
      x.set(to);
    }
  }, [idx, segW, x]);
  const pill = useAnimatedStyle(() => ({ width: segW, transform: [{ translateX: x.get() }] }));
  return (
    <View style={[styles.seg, { backgroundColor: c.elevated }]} onLayout={(e) => setW(e.nativeEvent.layout.width)}>
      {w ? <Animated.View style={[styles.segPill, { backgroundColor: c.surface }, pill]} /> : null}
      {options.map((o) => (
        <Tap key={o.id} scale={1} haptics="tap" onPress={() => onChange(o.id)} style={styles.segItem}>
          <Text style={[type.bodySmall, { color: o.id === value ? c.text : c.textSecondary, fontWeight: '600' }]}>{o.label}</Text>
        </Tap>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  locked: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    alignSelf: 'center',
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: radius.pill,
    marginBottom: 4,
  },
  chips: { flexDirection: 'row', gap: 8, paddingHorizontal: 4 },
  chip: { paddingHorizontal: 16, height: 36, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center' },
  seg: { flexDirection: 'row', borderRadius: radius.md, padding: 3, height: 42, marginBottom: 4 },
  segPill: { position: 'absolute', top: 3, bottom: 3, left: 0, borderRadius: radius.md - 3, elevation: 1 },
  segItem: { flex: 1, alignItems: 'center', justifyContent: 'center' },
});
