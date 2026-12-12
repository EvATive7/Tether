import * as Clipboard from 'expo-clipboard';
import { router } from 'expo-router';
import Check from 'lucide-react-native/icons/check';
import ChevronRight from 'lucide-react-native/icons/chevron-right';
import Languages from 'lucide-react-native/icons/languages';
import RefreshCw from 'lucide-react-native/icons/refresh-cw';
import Link2 from 'lucide-react-native/icons/link-2';
import Pencil from 'lucide-react-native/icons/pencil';
import QrCode from 'lucide-react-native/icons/qr-code';
import Trash2 from 'lucide-react-native/icons/trash-2';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { LANGUAGE_CODES, LANGUAGE_ENDONYMS, type LanguageSetting } from '@/i18n';
import { QuotaWindows, loadQuota } from '@/chat/Quota';
import { hasQuotaWindows } from '@/chat/usage';
import { errorCodeOf, errorKey } from '@/i18n/errors';
import { connectionPool } from '@/paseo/runtime';
import { paseoDataRuntime } from '@/paseo/data-runtime';
import { parsePairingLink } from '@/paseo/pairing';
import { usePairingForm } from '@/paseo/use-pairing-form';
import { HostIcon } from '@/shell/ContextSheet';
import { WorkspacePickerList } from '@/shell/WorkspacePickerList';
import { type ThemeMode, useApp } from '@/store/app';
import type { Host, SendBehavior } from '@/types';
import { radius, type, useTheme } from '@/theme';
import { haptic } from '@/ui/haptics';
import { PairingPanel } from '@/ui/PairingSheet';
import { ScreenHeader } from '@/ui/ScreenHeader';
import { Sheet, SheetSection } from '@/ui/Sheet';
import { SheetRow } from '@/ui/SheetRow';
import { Tap } from '@/ui/Tap';
import { toast } from '@/ui/Toast';

const SEND_BEHAVIORS: SendBehavior[] = ['queue', 'steer', 'interrupt'];

export default function SettingsScreen() {
  const { t } = useTranslation();
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const hosts = useApp((s) => s.hosts);
  const settings = useApp((s) => s.settings);
  const setSettings = useApp((s) => s.setSettings);
  const updateSettings = (patch: Partial<typeof settings>) => {
    setSettings(patch);
    void paseoDataRuntime.persistSettings(patch).catch(() => toast(t('settings.saveFailed')));
  };
  const [hostSheet, setHostSheet] = useState<Host | null>(null);
  const [hostMounted, setHostMounted] = useState(false);
  const [pairOpen, setPairOpen] = useState(false);
  const [pairMounted, setPairMounted] = useState(false);
  const [languageOpen, setLanguageOpen] = useState(false);
  const [languageMounted, setLanguageMounted] = useState(false);

  return (
    <View style={styles.root}>
      <ScreenHeader title={t('settings.title')} />
      <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: insets.bottom + 32, gap: 22 }}>
        <Group label={t('settings.computers')}>
          {hosts.map((h, i) => (
            <Row
              key={h.id}
              first={i === 0}
              leading={<HostIcon host={h} />}
              label={h.name || t('host.default')}
              detail={h.online ? t('host.onlineDetail', { relay: h.relay }) : t('host.offline')}
              onPress={() => {
                setHostMounted(true);
                setHostSheet(h);
              }}
            />
          ))}
          <Row
            first={hosts.length === 0}
            leading={<QrCode size={20} color={c.accent} strokeWidth={1.8} />}
            label={t('host.addByScan')}
            labelColor={c.accent}
            onPress={() => router.push('/scan')}
          />
          <Row
            leading={<Link2 size={20} color={c.accent} strokeWidth={1.8} />}
            label={t('host.addByLink')}
            labelColor={c.accent}
            onPress={() => {
              setPairMounted(true);
              setPairOpen(true);
            }}
          />
        </Group>

        <Group label={t('settings.sendWhileRunning')}>
          {SEND_BEHAVIORS.map((behavior, index) => {
            const selected = settings.sendBehavior === behavior;
            return (
              <Tap
                key={behavior}
                haptics="tap"
                onPress={() => {
                  haptic.tap();
                  updateSettings({ sendBehavior: behavior });
                }}
                style={[styles.row, index > 0 && { borderTopColor: c.border, borderTopWidth: StyleSheet.hairlineWidth }]}
              >
                <View style={styles.rowText}>
                  <Text style={[type.body, { color: c.text }]}>{t(SEND_BEHAVIOR_LABELS[behavior])}</Text>
                  <Text style={[type.caption, { color: c.textTertiary }]}>{t(SEND_BEHAVIOR_DETAILS[behavior])}</Text>
                </View>
                {selected ? <Check size={18} color={c.accent} /> : null}
              </Tap>
            );
          })}
        </Group>

        <Group label={t('usage.quota')}>
          <QuotaGroup hostId={hosts.find((h) => h.online)?.id ?? hosts[0]?.id} />
        </Group>

        <Group label={t('settings.appearance')}>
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
                  <Text
                    numberOfLines={2}
                    adjustsFontSizeToFit
                    minimumFontScale={0.8}
                    style={[type.bodySmall, { color: on ? c.onInk : c.text, fontWeight: '600', textAlign: 'center' }]}
                  >
                    {m === 'system' ? t('settings.themeSystem') : m === 'light' ? t('settings.themeLight') : t('settings.themeDark')}
                  </Text>
                </Tap>
              );
            })}
          </View>
          <View style={[styles.row, { borderTopColor: c.border, borderTopWidth: StyleSheet.hairlineWidth }]}>
            <Text style={[type.body, { color: c.text, flex: 1 }]}>{t('settings.haptics')}</Text>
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
          <Row
            leading={<Languages size={20} color={c.textSecondary} strokeWidth={1.8} />}
            label={t('settings.language')}
            detail={settings.language === 'system' ? t('language.system') : LANGUAGE_ENDONYMS[settings.language]}
            onPress={() => {
              setLanguageMounted(true);
              setLanguageOpen(true);
            }}
          />
        </Group>
      </ScrollView>

      {hostMounted ? <HostSheet host={hostSheet} onClose={() => setHostSheet(null)} /> : null}
      {pairMounted ? (
        <PairLinkSheet key={pairOpen ? 'pair-open' : 'pair-closed'} visible={pairOpen} onClose={() => setPairOpen(false)} />
      ) : null}
      {languageMounted ? (
        <LanguageSheet
          visible={languageOpen}
          onClose={() => setLanguageOpen(false)}
          onSelect={(language) => {
            haptic.tap();
            updateSettings({ language });
          }}
        />
      ) : null}
    </View>
  );
}

/** 额度分组：各 Provider 的额度窗口 + 手动刷新。没有数据时只显示一条说明。 */
function QuotaGroup({ hostId }: { hostId?: string }) {
  const { t } = useTranslation();
  const { c } = useTheme();
  const quotas = useApp((state) => (hostId ? state.quotaByHost[hostId] : undefined));
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!hostId) return;
    let active = true;
    void paseoDataRuntime.loadProviderQuota(hostId)
      .then(() => {
        if (active) setFailed(false);
      })
      .catch(() => {
        if (active) setFailed(true);
      });
    return () => {
      active = false;
    };
  }, [hostId]);

  const visible = (quotas ?? []).filter(hasQuotaWindows);
  return (
    <View>
      <Tap
        haptics="tap"
        onPress={() => {
          haptic.tap();
          loadQuota(hostId, true);
        }}
        style={styles.row}
      >
        <RefreshCw size={18} color={c.textSecondary} strokeWidth={1.9} />
        <Text style={[type.body, { color: c.text, flex: 1 }]}>{t('usage.refresh')}</Text>
        {quotas === undefined ? <ActivityIndicator size="small" color={c.textTertiary} /> : null}
      </Tap>
      {visible.length === 0 ? (
        <Text style={[type.caption, styles.quotaEmpty, { color: c.textTertiary, borderTopColor: c.border }]}>
          {failed ? t('usage.quotaFailed') : t('usage.quotaEmpty')}
        </Text>
      ) : (
        visible.map((quota) => (
          <View key={quota.providerId} style={[styles.quotaBlock, { borderTopColor: c.border }]}>
            <Text style={[type.bodySmall, { color: c.text, fontWeight: '600' }]}>{quota.displayName}</Text>
            <QuotaWindows quota={quota} />
          </View>
        ))
      )}
    </View>
  );
}

const SEND_BEHAVIOR_LABELS = {
  queue: 'settings.sendQueue',
  steer: 'settings.sendSteer',
  interrupt: 'settings.sendInterrupt',
} as const;

const SEND_BEHAVIOR_DETAILS = {
  queue: 'settings.sendQueueDetail',
  steer: 'settings.sendSteerDetail',
  interrupt: 'settings.sendInterruptDetail',
} as const;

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

function LanguageSheet({
  visible,
  onClose,
  onSelect,
}: {
  visible: boolean;
  onClose: () => void;
  onSelect: (language: LanguageSetting) => void;
}) {
  const { t } = useTranslation();
  const language = useApp((s) => s.settings.language);
  const choose = (next: LanguageSetting) => {
    onSelect(next);
    onClose();
  };
  return (
    <Sheet visible={visible} onClose={onClose} title={t('settings.language')}>
      <SheetSection>
        <SheetRow
          label={t('language.system')}
          selected={language === 'system'}
          onPress={() => choose('system')}
        />
        {LANGUAGE_CODES.map((code) => (
          <SheetRow
            key={code}
            label={LANGUAGE_ENDONYMS[code]}
            selected={language === code}
            onPress={() => choose(code)}
          />
        ))}
      </SheetSection>
    </Sheet>
  );
}

function PairLinkSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const { t } = useTranslation();
  const { c } = useTheme();
  const [link, setLink] = useState('');
  const [step, setStep] = useState<'link' | 'pair'>('link');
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
  const pairing = step === 'pair';
  const form = usePairingForm({
    visible: visible && pairing,
    link: pairing ? link : null,
    onClose,
    onSuccess: () => {
      haptic.success();
      onClose();
      toast(t('host.added'));
    },
  });

  const next = () => {
    try {
      parsePairingLink(link);
      haptic.light();
      setLinkError(null);
      setStep('pair');
    } catch (error) {
      haptic.warn();
      const code = errorCodeOf(error);
      setLinkError(code ? t(errorKey(code)) : t('pairing.invalidLink'));
    }
  };

  const paste = async () => {
    const value = (await Clipboard.getStringAsync().catch(() => '')).trim();
    if (!value) {
      toast(t('pairing.clipboardEmpty'));
      return;
    }
    haptic.tap();
    setLink(value);
    setLinkError(null);
  };

  return (
    <Sheet
      visible={visible}
      onClose={pairing ? form.cancel : onClose}
      title={pairing ? t('host.found') : t('host.addByLink')}
    >
      {pairing ? (
        <PairingPanel form={form} link={link} />
      ) : (
        <View style={{ gap: 12, paddingHorizontal: 4, paddingBottom: 4 }}>
          <Text style={[type.bodySmall, { color: c.textSecondary, textAlign: 'center' }]}>{t('pairing.instruction')}</Text>
          <View style={[styles.linkBox, { backgroundColor: c.elevated }]}>
            <TextInput
              autoFocus
              value={link}
              onChangeText={setLink}
              placeholder={t('pairing.placeholder')}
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
              <Text style={[type.caption, { color: c.accent, fontWeight: '600' }]}>{t('common.paste')}</Text>
            </Tap>
          </View>
          {linkError ? <Text style={[type.bodySmall, { color: c.danger, textAlign: 'center' }]}>{linkError}</Text> : null}
          <Tap
            haptics="light"
            disabled={!link.trim()}
            onPress={next}
            style={[styles.primary, { backgroundColor: c.ink, opacity: link.trim() ? 1 : 0.35 }]}
          >
            <Text style={[type.body, { color: c.onInk, fontWeight: '600' }]}>{t('common.continue')}</Text>
          </Tap>
        </View>
      )}
    </Sheet>
  );
}

function HostSheet({ host: target, onClose }: { host: Host | null; onClose: () => void }) {
  const { t } = useTranslation();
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
      toast(t('host.renameFailed'));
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
      title={name !== null ? t('common.rename') : confirm ? t('host.deleteTitle') : (host?.name || t('host.default'))}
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
            {saving ? <ActivityIndicator color={c.onInk} /> : <Text style={[type.body, { color: c.onInk, fontWeight: '600' }]}>{t('common.save')}</Text>}
          </Tap>
        </View>
      ) : confirm ? (
        <View style={{ gap: 12, paddingHorizontal: 4, paddingBottom: 4 }}>
          <Text style={[type.bodySmall, { color: c.textSecondary, textAlign: 'center' }]}>
            {t('host.deleteBody')}
          </Text>
          <Tap haptics={saving ? false : 'tap'} disabled={saving} onPress={() => setConfirm(false)} style={[styles.primary, { backgroundColor: c.elevated }]}>
            <Text style={[type.body, { color: c.text, fontWeight: '600' }]}>{t('common.cancel')}</Text>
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
                  toast(t('host.deleted'));
                })
                .catch(() => toast(t('host.deleteFailed')))
                .finally(() => setSaving(false));
            }}
            style={[styles.primary, { backgroundColor: c.danger, opacity: saving ? 0.7 : 1 }]}
          >
            {saving ? <ActivityIndicator color="#fff" /> : <Text style={[type.body, { color: '#fff', fontWeight: '600' }]}>{t('common.delete')}</Text>}
          </Tap>
        </View>
      ) : (
        <>
          <SheetSection label={t('host.defaultWorkspace')}>
            <WorkspacePickerList
              hostId={host?.id ?? ''}
              selectedId={host ? wsByHost[host.id] : undefined}
              maxHeight={260}
              onSelect={(w) => {
                if (!host) return;
                setDefaultWorkspace(host.id, w.id);
                void paseoDataRuntime.persistWorkspace(host.id, w.id).catch(() => toast(t('host.defaultWorkspaceFailed')));
              }}
            />
          </SheetSection>
          <View style={{ height: 8 }} />
          <SheetRow icon={Pencil} label={t('common.rename')} onPress={() => setName(host?.name ?? '')} />
          <SheetRow icon={Trash2} label={t('common.delete')} danger onPress={() => setConfirm(true)} />
        </>
      )}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  group: { borderRadius: radius.lg, borderWidth: StyleSheet.hairlineWidth, overflow: 'hidden' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 58, paddingHorizontal: 16, paddingVertical: 8 },
  rowText: { flex: 1, gap: 2 },
  quotaEmpty: { paddingHorizontal: 16, paddingVertical: 12, borderTopWidth: StyleSheet.hairlineWidth },
  quotaBlock: { paddingHorizontal: 16, paddingVertical: 12, gap: 6, borderTopWidth: StyleSheet.hairlineWidth },
  themeRow: { flexDirection: 'row', gap: 8, padding: 12 },
  themeBtn: { flex: 1, minHeight: 40, paddingHorizontal: 10, paddingVertical: 8, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center' },
  input: { borderRadius: radius.md, paddingHorizontal: 14, height: 50 },
  linkBox: { flexDirection: 'row', alignItems: 'center', borderRadius: radius.md, paddingLeft: 14, paddingRight: 8, height: 50, gap: 8 },
  linkInput: { flex: 1, paddingVertical: 0 },
  pasteBtn: { paddingHorizontal: 12, height: 34, borderRadius: radius.sm, alignItems: 'center', justifyContent: 'center' },
  primary: { height: 48, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center' },
});
