import { Brain, ChevronRight, Cpu, Layers, Lock, Shield } from 'lucide-react-native';
import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { paseoDataRuntime } from '@/paseo/data-runtime';
import { providerOf, providersForHost, useActiveConfig, useApp } from '@/store/app';
import { radius, type, useTheme } from '@/theme';
import type { AgentConfig } from '@/types';
import { Sheet, SheetSection } from '@/ui/Sheet';
import { SheetRow } from '@/ui/SheetRow';
import { Tap } from '@/ui/Tap';
import { toast } from '@/ui/Toast';

type Props = { visible: boolean; onClose: () => void };
type Page = 'root' | 'provider' | 'model' | 'thinking' | 'mode';

/**
 * 多层模型与权限配置弹层：
 * - 第一层（总览）：Provider（对话开始后锁定）、模型、思考强度、权限模式
 * - 第二层（子列表）：点击对应条目进入独立列表；新对话切换 Provider 后自动联动跳选模型
 */
export function ModelSheet({ visible, onClose }: Props) {
  const { c } = useTheme();
  const { config, locked } = useActiveConfig();
  const activeId = useApp((s) => s.activeId);
  const hostId = useApp((s) => s.hostId);
  const providers = providersForHost(hostId);
  const setDraft = useApp((s) => s.setDraftConfig);
  const setConv = useApp((s) => s.setConversationConfig);
  const provider = providerOf(config.provider, hostId);

  const [page, setPage] = useState<Page>('root');
  const [wasVisible, setWasVisible] = useState(visible);
  if (visible !== wasVisible) {
    setWasVisible(visible);
    if (visible) setPage('root');
  }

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
  const currentModel = provider.models.find((m) => m.id === config.modelId);
  const currentThinking = thinkingOptions.find((t) => t.id === config.thinkingId);
  const currentMode = provider.modes.find((m) => m.id === config.modeId);

  const title =
    page === 'provider'
      ? '选择 Provider'
      : page === 'model'
        ? `${provider.name || '当前'} · 模型`
        : page === 'thinking'
          ? '思考强度'
          : page === 'mode'
            ? '权限模式'
            : '模型与权限';

  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title={title}
      onBack={page !== 'root' ? () => setPage('root') : undefined}
    >
      {page === 'root' ? (
        <>
          <SheetSection>
            <SheetRow
              icon={Layers}
              label="Provider"
              description={locked ? '对话开始后不可更换 Provider' : undefined}
              disabled={locked || providers.length <= 1}
              trailing={
                <View style={styles.trailing}>
                  <Text numberOfLines={1} style={[type.bodySmall, { color: c.textSecondary, maxWidth: 140 }]}>
                    {provider.name || '未选择'}
                  </Text>
                  {locked ? (
                    <Lock size={15} color={c.textTertiary} />
                  ) : providers.length > 1 ? (
                    <ChevronRight size={17} color={c.textTertiary} />
                  ) : null}
                </View>
              }
              onPress={() => setPage('provider')}
            />
            <SheetRow
              icon={Cpu}
              label="模型"
              description={currentModel?.description}
              disabled={provider.models.length === 0}
              trailing={
                <View style={styles.trailing}>
                  <Text numberOfLines={1} style={[type.bodySmall, { color: c.textSecondary, maxWidth: 160 }]}>
                    {currentModel?.name ?? (config.modelId || '选择模型')}
                  </Text>
                  {provider.models.length > 0 ? <ChevronRight size={17} color={c.textTertiary} /> : null}
                </View>
              }
              onPress={() => setPage('model')}
            />
            {provider.modes.length > 1 ? (
              <SheetRow
                icon={Shield}
                label="权限模式"
                description={currentMode?.description}
                trailing={
                  <View style={styles.trailing}>
                    <Text numberOfLines={1} style={[type.bodySmall, { color: c.textSecondary, maxWidth: 140 }]}>
                      {currentMode?.name ?? config.modeId}
                    </Text>
                    <ChevronRight size={17} color={c.textTertiary} />
                  </View>
                }
                onPress={() => setPage('mode')}
              />
            ) : null}
            {thinkingOptions.length > 4 ? (
              <SheetRow
                icon={Brain}
                label="思考强度"
                description={currentThinking?.description}
                trailing={
                  <View style={styles.trailing}>
                    <Text numberOfLines={1} style={[type.bodySmall, { color: c.textSecondary, maxWidth: 140 }]}>
                      {currentThinking?.name ?? config.thinkingId}
                    </Text>
                    <ChevronRight size={17} color={c.textTertiary} />
                  </View>
                }
                onPress={() => setPage('thinking')}
              />
            ) : null}
          </SheetSection>

          {thinkingOptions.length > 1 && thinkingOptions.length <= 4 ? (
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
                      <Text style={[type.bodySmall, { color: on ? c.onInk : c.text, fontWeight: '600' }]}>
                        {t.name}
                      </Text>
                    </Tap>
                  );
                })}
              </View>
            </SheetSection>
          ) : null}
        </>
      ) : null}

      {page === 'provider' ? (
        <SheetSection>
          {providers.map((p) => (
            <SheetRow
              key={p.id}
              icon={Layers}
              label={p.name}
              description={`${p.models.length} 个可用模型`}
              selected={p.id === config.provider}
              onPress={() => {
                if (p.id !== config.provider) update({ provider: p.id });
                setPage('model');
              }}
            />
          ))}
        </SheetSection>
      ) : null}

      {page === 'model' ? (
        <SheetSection>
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
                setPage('root');
              }}
            />
          ))}
        </SheetSection>
      ) : null}

      {page === 'thinking' ? (
        <SheetSection>
          {thinkingOptions.map((t) => (
            <SheetRow
              key={t.id}
              label={t.name}
              description={t.description}
              selected={t.id === config.thinkingId}
              onPress={() => {
                update({ thinkingId: t.id });
                setPage('root');
              }}
            />
          ))}
        </SheetSection>
      ) : null}

      {page === 'mode' ? (
        <SheetSection>
          {provider.modes.map((m) => (
            <SheetRow
              key={m.id}
              label={m.name}
              description={m.description}
              selected={m.id === config.modeId}
              onPress={() => {
                update({ modeId: m.id });
                setPage('root');
              }}
            />
          ))}
        </SheetSection>
      ) : null}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  trailing: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingHorizontal: 4, paddingBottom: 4 },
  chip: { paddingHorizontal: 16, height: 36, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center' },
});
