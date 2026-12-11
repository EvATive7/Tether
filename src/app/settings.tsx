import * as Clipboard from 'expo-clipboard';
import { router } from 'expo-router';
import { ChevronRight, Link2, Pencil, QrCode, Trash2 } from 'lucide-react-native';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { connectionPool } from '@/paseo/runtime';
import { paseoDataRuntime } from '@/paseo/data-runtime';
import { PairingLinkError, parsePairingLink } from '@/paseo/pairing';
import { usePairingForm } from '@/paseo/use-pairing-form';
import { HostIcon } from '@/shell/ContextSheet';
import { WorkspacePickerList } from '@/shell/WorkspacePickerList';
import { type ThemeMode, useApp } from '@/store/app';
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
  const updateSettings = (patch: Partial<typeof settings>) => {
    setSettings(patch);
    void paseoDataRuntime.persistSettings(patch).catch(() => toast('设置保存失败'));
  };
  const [hostSheet, setHostSheet] = useState<Host | null>(null);
  const [pairOpen, setPairOpen] = useState(false);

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
          <Row
            leading={<Link2 size={20} color={c.accent} strokeWidth={1.8} />}
            label="输入配对链接"
            labelColor={c.accent}
            onPress={() => setPairOpen(true)}
          />
        </Group>

        <Group label="外观">
          <View style={[styles.themeRow]}>
            {(['system', 'light', 'dark'] as ThemeMode[]).map((m) => {
              const on = settings.theme === m;
              return (
                <Tap
                  key={m}
                  haptics="tap"
                  onPress={() => updateSettings({ theme: m })}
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
                updateSettings({ haptics: v });
                if (v) haptic.tap();
              }}
              trackColor={{ true: c.accent, false: c.borderStrong }}
              thumbColor="#fff"
            />
          </View>
        </Group>

        <Text style={[type.caption, { color: c.textTertiary, textAlign: 'center' }]}>Paseo 安全连接 · 对话与时间线按需缓存</Text>
      </ScrollView>

      <HostSheet host={hostSheet} onClose={() => setHostSheet(null)} />
      <PairLinkSheet key={pairOpen ? 'pair-open' : 'pair-closed'} visible={pairOpen} onClose={() => setPairOpen(false)} />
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

function PairLinkSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const { c } = useTheme();
  const [link, setLink] = useState('');
  const [step, setStep] = useState<'link' | 'name'>('link');
  const [linkError, setLinkError] = useState<string | null>(null);
  const wasVisible = useRef(false);
  useEffect(() => {
    if (visible && !wasVisible.current) {
      setLink('');
      setStep('link');
      setLinkError(null);
    }
    wasVisible.current = visible;
  }, [visible]);
  const form = usePairingForm({
    visible: visible && step === 'name',
    link: step === 'name' ? link : null,
    onClose,
    onSuccess: () => {
      haptic.success();
      onClose();
      toast('已安全添加');
    },
  });

  const next = () => {
    try {
      parsePairingLink(link);
      haptic.light();
      setLinkError(null);
      setStep('name');
    } catch (error) {
      haptic.warn();
      setLinkError(error instanceof PairingLinkError ? error.message : '配对链接无效');
    }
  };

  const paste = async () => {
    const value = (await Clipboard.getStringAsync().catch(() => '')).trim();
    if (!value) {
      toast('剪贴板是空的');
      return;
    }
    haptic.tap();
    setLink(value);
    setLinkError(null);
  };

  return (
    <Sheet visible={visible} onClose={form.cancel} title={step === 'link' ? '输入配对链接' : '已找到电脑'}>
      {step === 'link' ? (
        <View style={{ gap: 12, paddingHorizontal: 4, paddingBottom: 4 }}>
          <Text style={[type.bodySmall, { color: c.textSecondary, textAlign: 'center' }]}>在电脑上运行 paseo daemon pair 复制配对链接后粘贴到此处</Text>
          <View style={[styles.linkBox, { backgroundColor: c.elevated }]}>
            <TextInput
              autoFocus
              value={link}
              onChangeText={setLink}
              placeholder="例如 paseo://pair#offer=…"
              placeholderTextColor={c.textTertiary}
              autoCapitalize="none"
              autoCorrect={false}
              style={[type.bodySmall, styles.linkInput, { color: c.text }]}
              cursorColor={c.accent}
              selectionColor={c.selection}
              selectionHandleColor={c.accent}
              returnKeyType="done"
              onSubmitEditing={next}
            />
            <Tap haptics="tap" onPress={paste} style={[styles.pasteBtn, { backgroundColor: c.surface }]}>
              <Text style={[type.caption, { color: c.accent, fontWeight: '600' }]}>粘贴</Text>
            </Tap>
          </View>
          {linkError ? <Text style={[type.bodySmall, { color: c.danger, textAlign: 'center' }]}>{linkError}</Text> : null}
          <Tap
            haptics="light"
            disabled={!link.trim()}
            onPress={next}
            style={[styles.primary, { backgroundColor: c.ink, opacity: link.trim() ? 1 : 0.35 }]}
          >
            <Text style={[type.body, { color: c.onInk, fontWeight: '600' }]}>继续</Text>
          </Tap>
        </View>
      ) : (
        <View style={{ gap: 12, paddingHorizontal: 4, paddingBottom: 4 }}>
          <Text style={[type.bodySmall, { color: c.textSecondary, textAlign: 'center' }]}>连接成功后会安全保存这台电脑，并在后台保持连接</Text>
          <TextInput
            autoFocus
            value={form.name}
            onChangeText={form.setName}
            editable={!form.saving}
            selectTextOnFocus
            style={[type.body, styles.input, { color: c.text, backgroundColor: c.elevated }]}
            cursorColor={c.accent}
            selectionColor={c.selection}
            selectionHandleColor={c.accent}
            returnKeyType={form.passwordRequired ? 'next' : 'done'}
            onSubmitEditing={form.passwordRequired ? undefined : () => void form.save()}
          />
          {form.passwordRequired ? (
            <TextInput
              value={form.password}
              onChangeText={form.setPassword}
              editable={!form.saving}
              secureTextEntry
              autoCapitalize="none"
              autoCorrect={false}
              placeholder="电脑密码"
              placeholderTextColor={c.textTertiary}
              style={[type.body, styles.input, { color: c.text, backgroundColor: c.elevated }]}
              cursorColor={c.accent}
              selectionColor={c.selection}
              selectionHandleColor={c.accent}
              returnKeyType="done"
              onSubmitEditing={() => void form.save()}
            />
          ) : null}
          {form.errorMessage ? <Text style={[type.bodySmall, { color: c.danger, textAlign: 'center' }]}>{form.errorMessage}</Text> : null}
          <Tap
            haptics={form.saving ? false : 'light'}
            disabled={form.saving}
            onPress={() => void form.save()}
            style={[styles.primary, { backgroundColor: c.ink, opacity: form.saving ? 0.68 : 1 }]}
          >
            {form.saving ? <ActivityIndicator color={c.onInk} /> : <Text style={[type.body, { color: c.onInk, fontWeight: '600' }]}>安全添加</Text>}
          </Tap>
        </View>
      )}
    </Sheet>
  );
}

function HostSheet({ host: target, onClose }: { host: Host | null; onClose: () => void }) {
  const { c } = useTheme();
  // 关闭动画期间保留上一次的内容；重新打开时回到菜单页
  const [host, setHost] = useState(target);
  const [prev, setPrev] = useState(target);
  const workspaces = useApp((s) => s.workspaces);
  const wsByHost = useApp((s) => s.workspaceByHost);
  const setDefaultWorkspace = useApp((s) => s.setDefaultWorkspace);
  const [name, setName] = useState<string | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [saving, setSaving] = useState(false);
  if (target !== prev) {
    setPrev(target);
    if (target) {
      setHost(target);
      setName(null);
      setConfirm(false);
    }
  }
  const close = () => onClose();
  const saveName = async () => {
    if (!host || !name?.trim() || saving) return;
    setSaving(true);
    try {
      if (!await connectionPool.renameHost(host.id, name.trim())) throw new Error('host_not_found');
      close();
    } catch {
      toast('电脑名称保存失败，请重试');
    } finally {
      setSaving(false);
    }
  };
  const wsCount = host ? workspaces.filter((w) => w.hostId === host.id).length : 0;
  return (
    <Sheet
      visible={!!target}
      onClose={close}
      disableBodyPan={name === null && !confirm && wsCount > 4}
      title={name !== null ? '重命名' : confirm ? '删除这台电脑？' : host?.name}
    >
      {name !== null ? (
        <View style={{ gap: 12, paddingHorizontal: 4, paddingBottom: 4 }}>
          <TextInput
            autoFocus
            value={name}
            onChangeText={setName}
            editable={!saving}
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
            disabled={!name.trim() || saving}
            onPress={() => void saveName()}
            style={[styles.primary, { backgroundColor: c.ink, opacity: name.trim() && !saving ? 1 : 0.35 }]}
          >
            {saving ? <ActivityIndicator color={c.onInk} /> : <Text style={[type.body, { color: c.onInk, fontWeight: '600' }]}>保存</Text>}
          </Tap>
        </View>
      ) : confirm ? (
        <View style={{ gap: 12, paddingHorizontal: 4, paddingBottom: 4 }}>
          <Text style={[type.bodySmall, { color: c.textSecondary, textAlign: 'center' }]}>
            删除后需要重新扫码或输入配对链接才能连接这台电脑。电脑上的对话不会被删除。
          </Text>
          <Tap haptics={saving ? false : 'tap'} disabled={saving} onPress={() => setConfirm(false)} style={[styles.primary, { backgroundColor: c.elevated }]}>
            <Text style={[type.body, { color: c.text, fontWeight: '600' }]}>取消</Text>
          </Tap>
          <Tap
            haptics={saving ? false : 'light'}
            disabled={saving}
            onPress={() => {
              if (!host || saving) return;
              setSaving(true);
              void connectionPool.removeHost(host.id)
                .then((removed) => {
                  if (!removed) throw new Error('host_not_found');
                  close();
                  toast('已删除');
                })
                .catch(() => toast('删除失败，请重试'))
                .finally(() => setSaving(false));
            }}
            style={[styles.primary, { backgroundColor: c.danger, opacity: saving ? 0.7 : 1 }]}
          >
            {saving ? <ActivityIndicator color="#fff" /> : <Text style={[type.body, { color: '#fff', fontWeight: '600' }]}>删除</Text>}
          </Tap>
        </View>
      ) : (
        <>
          <SheetSection label="默认工作区">
            <WorkspacePickerList
              hostId={host?.id ?? ''}
              selectedId={host ? wsByHost[host.id] : undefined}
              maxHeight={260}
              onSelect={(w) => {
                if (!host) return;
                setDefaultWorkspace(host.id, w.id);
                void paseoDataRuntime.persistWorkspace(host.id, w.id).catch(() => toast('默认工作区保存失败'));
              }}
            />
          </SheetSection>
          <View style={{ height: 8 }} />
          <SheetRow icon={Pencil} label="重命名" onPress={() => setName(host?.name ?? '')} />
          <SheetRow icon={Trash2} label="删除" danger onPress={() => setConfirm(true)} />
        </>
      )}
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
  linkBox: { flexDirection: 'row', alignItems: 'center', borderRadius: radius.md, paddingLeft: 14, paddingRight: 8, height: 50, gap: 8 },
  linkInput: { flex: 1, paddingVertical: 0 },
  pasteBtn: { paddingHorizontal: 12, height: 34, borderRadius: radius.sm, alignItems: 'center', justifyContent: 'center' },
  primary: { height: 48, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center' },
});
