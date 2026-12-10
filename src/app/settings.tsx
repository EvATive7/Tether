import * as Clipboard from 'expo-clipboard';
import { router } from 'expo-router';
import { ChevronRight, FolderOpen, Link2, Pencil, QrCode, Trash2 } from 'lucide-react-native';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, ScrollView, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { CredentialVaultError } from '@/paseo/credentials';
import { PairingConnectionError } from '@/paseo/connection-pool';
import { PairingLinkError, parsePairingLink } from '@/paseo/pairing';
import { connectionPool } from '@/paseo/runtime';
import { HostIcon } from '@/shell/ContextSheet';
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
                if (v) haptic.tap();
              }}
              trackColor={{ true: c.accent, false: c.borderStrong }}
              thumbColor="#fff"
            />
          </View>
        </Group>

        <Text style={[type.caption, { color: c.textTertiary, textAlign: 'center' }]}>Tether · 对话数据仍为原型</Text>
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
  const [hostName, setHostName] = useState('新电脑');
  const [password, setPassword] = useState('');
  const [passwordRequired, setPasswordRequired] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const attempt = useRef(0);

  useEffect(() => () => {
    attempt.current += 1;
  }, []);

  const next = () => {
    try {
      parsePairingLink(link);
      haptic.light();
      setErrorMessage(null);
      setStep('name');
    } catch (error) {
      haptic.warn();
      setErrorMessage(error instanceof PairingLinkError ? error.message : '配对链接无效');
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
    setErrorMessage(null);
  };

  const save = async (allowConnectionChange = false) => {
    if (!link || saving) return;
    const currentAttempt = ++attempt.current;
    setSaving(true);
    setErrorMessage(null);
    try {
      await connectionPool.pair({
        link,
        displayName: hostName.trim() || '新电脑',
        ...(password ? { password } : {}),
        ...(allowConnectionChange ? { allowConnectionChange: true } : {}),
      });
      if (attempt.current !== currentAttempt) return;
      haptic.success();
      onClose();
      toast('已安全添加');
    } catch (error) {
      if (attempt.current !== currentAttempt) return;
      if (error instanceof CredentialVaultError && error.code === 'confirmation_required') {
        setSaving(false);
        Alert.alert(
          '安全信息已变化',
          '这台电脑的加密密钥或中继地址与之前保存的不一致。请只在你确认电脑已重新配对时继续。',
          [
            { text: '取消', style: 'cancel' },
            { text: '确认并替换', style: 'destructive', onPress: () => void save(true) },
          ],
        );
        return;
      }
      if (
        error instanceof PairingConnectionError &&
        (error.code === 'password_required' || error.code === 'incorrect_password')
      ) {
        setPasswordRequired(true);
      }
      haptic.warn();
      setErrorMessage(error instanceof Error ? error.message : '无法添加这台电脑');
    } finally {
      if (attempt.current === currentAttempt) setSaving(false);
    }
  };

  return (
    <Sheet visible={visible} onClose={saving ? () => undefined : onClose} title={step === 'link' ? '输入配对链接' : '已找到电脑'}>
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
          {errorMessage ? <Text style={[type.bodySmall, { color: c.danger, textAlign: 'center' }]}>{errorMessage}</Text> : null}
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
            value={hostName}
            onChangeText={setHostName}
            editable={!saving}
            selectTextOnFocus
            style={[type.body, styles.input, { color: c.text, backgroundColor: c.elevated }]}
            cursorColor={c.accent}
            selectionColor={c.selection}
            selectionHandleColor={c.accent}
            returnKeyType={passwordRequired ? 'next' : 'done'}
            onSubmitEditing={passwordRequired ? undefined : () => void save()}
          />
          {passwordRequired ? (
            <TextInput
              value={password}
              onChangeText={setPassword}
              editable={!saving}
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
              onSubmitEditing={() => void save()}
            />
          ) : null}
          {errorMessage ? <Text style={[type.bodySmall, { color: c.danger, textAlign: 'center' }]}>{errorMessage}</Text> : null}
          <Tap
            haptics={saving ? false : 'light'}
            disabled={saving}
            onPress={() => void save()}
            style={[styles.primary, { backgroundColor: c.ink, opacity: saving ? 0.68 : 1 }]}
          >
            {saving ? <ActivityIndicator color={c.onInk} /> : <Text style={[type.body, { color: c.onInk, fontWeight: '600' }]}>安全添加</Text>}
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
            删除后需要重新扫码或输入配对链接才能连接这台电脑。电脑上的对话不会被删除。
          </Text>
          <Tap haptics="tap" onPress={() => setConfirm(false)} style={[styles.primary, { backgroundColor: c.elevated }]}>
            <Text style={[type.body, { color: c.text, fontWeight: '600' }]}>取消</Text>
          </Tap>
          <Tap
            haptics="light"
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
