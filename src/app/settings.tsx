import { router } from 'expo-router';
import { ChevronRight, QrCode, Trash2, Pencil, FolderOpen } from 'lucide-react-native';
import { type ReactNode, useState } from 'react';
import { ScrollView, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { HostIcon } from '@/shell/ContextSheet';
import { allProviders, configLabel, providerOf, type ThemeMode, useApp } from '@/store/app';
import type { Host } from '@/types';
import { radius, type, useTheme } from '@/theme';
import { haptic } from '@/ui/haptics';
import { ScreenHeader } from '@/ui/ScreenHeader';
import { Sheet, SheetSection } from '@/ui/Sheet';
import { SheetRow } from '@/ui/SheetRow';
import { Tap } from '@/ui/Tap';
import { toast } from '@/ui/Toast';

export default function SettingsScreen() {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const hosts = useApp((s) => s.hosts);
  const settings = useApp((s) => s.settings);
  const setSettings = useApp((s) => s.setSettings);
  const [hostSheet, setHostSheet] = useState<Host | null>(null);
  const [defaultsOpen, setDefaultsOpen] = useState(false);

  return (
    <View style={[styles.root, { backgroundColor: c.bg }]}>
      <ScreenHeader title="设置" />
      <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: insets.bottom + 32, gap: 22 }}>
        <Group label="电脑">
          {hosts.map((h, i) => (
            <Row
              key={h.id}
              first={i === 0}
              leading={<HostIcon host={h} />}
              label={h.name}
              detail={h.online ? `在线 · ${h.relay}` : '离线'}
              onPress={() => setHostSheet(h)}
            />
          ))}
          <Row
            first={hosts.length === 0}
            leading={<QrCode size={20} color={c.accent} strokeWidth={1.8} />}
            label="扫码添加电脑"
            labelColor={c.accent}
            onPress={() => router.push('/scan')}
          />
        </Group>

        <Group label="新对话默认值">
          <Row first label="Provider 与模型" detail={`${providerOf(settings.defaults.provider).name} · ${configLabel(settings.defaults)}`} onPress={() => setDefaultsOpen(true)} />
        </Group>

        <Group label="外观">
          <View style={[styles.themeRow]}>
            {(['system', 'light', 'dark'] as ThemeMode[]).map((m) => {
              const on = settings.theme === m;
              return (
                <Tap
                  key={m}
                  haptics="tap"
                  onPress={() => setSettings({ theme: m })}
                  style={[styles.themeBtn, { backgroundColor: on ? c.ink : c.elevated }]}
                >
                  <Text style={[type.bodySmall, { color: on ? c.onInk : c.text, fontWeight: '600' }]}>
                    {m === 'system' ? '跟随系统' : m === 'light' ? '浅色' : '深色'}
                  </Text>
                </Tap>
              );
            })}
          </View>
          <View style={[styles.row, { borderTopColor: c.border, borderTopWidth: StyleSheet.hairlineWidth }]}>
            <Text style={[type.body, { color: c.text, flex: 1 }]}>触感反馈</Text>
            <Switch
              value={settings.haptics}
              onValueChange={(v) => {
                setSettings({ haptics: v });
                if (v) haptic.light();
              }}
              trackColor={{ true: c.accent, false: c.borderStrong }}
              thumbColor="#fff"
            />
          </View>
        </Group>

        <Text style={[type.caption, { color: c.textTertiary, textAlign: 'center' }]}>Tether 原型 · 当前所有数据均为模拟</Text>
      </ScrollView>

      <HostSheet host={hostSheet} onClose={() => setHostSheet(null)} />
      <DefaultsSheet visible={defaultsOpen} onClose={() => setDefaultsOpen(false)} />
    </View>
  );
}

function Group({ label, children }: { label: string; children: ReactNode }) {
  const { c } = useTheme();
  return (
    <View>
      <Text style={[type.caption, { color: c.textTertiary, marginLeft: 6, marginBottom: 8 }]}>{label}</Text>
      <View style={[styles.group, { backgroundColor: c.surface, borderColor: c.border }]}>{children}</View>
    </View>
  );
}

function Row({
  leading,
  label,
  labelColor,
  detail,
  first,
  onPress,
}: {
  leading?: ReactNode;
  label: string;
  labelColor?: string;
  detail?: string;
  first?: boolean;
  onPress?: () => void;
}) {
  const { c } = useTheme();
  return (
    <Tap
      highlight
      scale={0.99}
      haptics="tap"
      onPress={onPress}
      style={[styles.row, !first && { borderTopColor: c.border, borderTopWidth: StyleSheet.hairlineWidth }]}
    >
      {leading}
      <View style={{ flex: 1 }}>
        <Text style={[type.body, { color: labelColor ?? c.text }]}>{label}</Text>
        {detail ? <Text style={[type.caption, { color: c.textTertiary }]}>{detail}</Text> : null}
      </View>
      <ChevronRight size={18} color={c.textTertiary} />
    </Tap>
  );
}

function HostSheet({ host: target, onClose }: { host: Host | null; onClose: () => void }) {
  const { c } = useTheme();
  // 关闭动画期间保留上一次的内容；重新打开时回到菜单页
  const [host, setHost] = useState(target);
  const [prev, setPrev] = useState(target);
  const renameHost = useApp((s) => s.renameHost);
  const removeHost = useApp((s) => s.removeHost);
  const workspaces = useApp((s) => s.workspaces);
  const wsByHost = useApp((s) => s.workspaceByHost);
  const setDefaultWorkspace = useApp((s) => s.setDefaultWorkspace);
  const [name, setName] = useState<string | null>(null);
  const [confirm, setConfirm] = useState(false);
  if (target !== prev) {
    setPrev(target);
    if (target) {
      setHost(target);
      setName(null);
      setConfirm(false);
    }
  }
  const close = () => onClose();
  const saveName = () => {
    if (host && name?.trim()) renameHost(host.id, name.trim());
    close();
  };
  return (
    <Sheet visible={!!target} onClose={close} title={name !== null ? '重命名' : confirm ? '删除这台电脑？' : host?.name}>
      {name !== null ? (
        <View style={{ gap: 12, paddingHorizontal: 4, paddingBottom: 4 }}>
          <TextInput
            autoFocus
            value={name}
            onChangeText={setName}
            selectTextOnFocus
            style={[type.body, styles.input, { color: c.text, backgroundColor: c.elevated }]}
            cursorColor={c.accent}
            selectionColor={c.selection}
            selectionHandleColor={c.accent}
            returnKeyType="done"
            onSubmitEditing={saveName}
          />
          <Tap
            haptics="light"
            disabled={!name.trim()}
            onPress={saveName}
            style={[styles.primary, { backgroundColor: c.ink, opacity: name.trim() ? 1 : 0.35 }]}
          >
            <Text style={[type.body, { color: c.onInk, fontWeight: '600' }]}>保存</Text>
          </Tap>
        </View>
      ) : confirm ? (
        <View style={{ gap: 12, paddingHorizontal: 4, paddingBottom: 4 }}>
          <Text style={[type.bodySmall, { color: c.textSecondary, textAlign: 'center' }]}>
            删除后需要重新扫码才能连接这台电脑。电脑上的对话不会被删除。
          </Text>
          <Tap haptics="tap" onPress={() => setConfirm(false)} style={[styles.primary, { backgroundColor: c.elevated }]}>
            <Text style={[type.body, { color: c.text, fontWeight: '600' }]}>取消</Text>
          </Tap>
          <Tap
            haptics="medium"
            onPress={() => {
              if (host) removeHost(host.id);
              close();
              toast('已删除');
            }}
            style={[styles.primary, { backgroundColor: c.danger }]}
          >
            <Text style={[type.body, { color: '#fff', fontWeight: '600' }]}>删除</Text>
          </Tap>
        </View>
      ) : (
        <>
          <SheetSection label="默认工作区">
            {workspaces
              .filter((w) => w.hostId === host?.id)
              .map((w) => (
                <SheetRow
                  key={w.id}
                  icon={FolderOpen}
                  label={w.name}
                  description={w.path}
                  selected={host ? wsByHost[host.id] === w.id : false}
                  onPress={() => host && setDefaultWorkspace(host.id, w.id)}
                />
              ))}
          </SheetSection>
          <View style={{ height: 8 }} />
          <SheetRow icon={Pencil} label="重命名" onPress={() => setName(host?.name ?? '')} />
          <SheetRow icon={Trash2} label="删除" danger onPress={() => setConfirm(true)} />
        </>
      )}
    </Sheet>
  );
}

function DefaultsSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const settings = useApp((s) => s.settings);
  const setSettings = useApp((s) => s.setSettings);
  const d = settings.defaults;
  return (
    <Sheet visible={visible} onClose={onClose} title="新对话默认值">
      {allProviders.map((p) => (
        <SheetSection key={p.id} label={p.name}>
          {p.models.map((m) => (
            <SheetRow
              key={m.id}
              label={m.name}
              selected={d.provider === p.id && d.modelId === m.id}
              onPress={() => {
                setSettings({
                  defaults: {
                    provider: p.id,
                    modelId: m.id,
                    thinkingId: p.thinking[Math.min(1, p.thinking.length - 1)].id,
                    modeId: p.modes[0].id,
                  },
                });
                setTimeout(onClose, 120);
              }}
            />
          ))}
        </SheetSection>
      ))}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  group: { borderRadius: radius.lg, borderWidth: StyleSheet.hairlineWidth, overflow: 'hidden' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 58, paddingHorizontal: 16, paddingVertical: 8 },
  themeRow: { flexDirection: 'row', gap: 8, padding: 12 },
  themeBtn: { flex: 1, height: 40, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center' },
  input: { borderRadius: radius.md, paddingHorizontal: 14, height: 50 },
  primary: { height: 48, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center' },
});
