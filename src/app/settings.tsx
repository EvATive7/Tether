import * as Clipboard from 'expo-clipboard';
import { router, useLocalSearchParams } from 'expo-router';
import ChevronRight from 'lucide-react-native/icons/chevron-right';
import Copy from 'lucide-react-native/icons/copy';
import Languages from 'lucide-react-native/icons/languages';
import Link2 from 'lucide-react-native/icons/link-2';
import Pencil from 'lucide-react-native/icons/pencil';
import QrCode from 'lucide-react-native/icons/qr-code';
import Trash2 from 'lucide-react-native/icons/trash-2';
import { type ReactNode, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { LANGUAGE_CODES, LANGUAGE_ENDONYMS, type LanguageSetting } from '@/i18n';
import { useSettingsQuota } from '@/chat/Quota';
import { quotaSummary } from '@/chat/usage';
import { errorCodeOf, errorKey } from '@/i18n/errors';
import { connectionPool } from '@/paseo/runtime';
import { paseoDataRuntime } from '@/paseo/data-runtime';
import { parsePairingLink } from '@/paseo/pairing';
import { dismissPairingIntent, type PairingIntent, usePairingIntent } from '@/paseo/pairing-intent';
import { usePairingForm } from '@/paseo/use-pairing-form';
import { HostIcon } from '@/shell/HostIcon';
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
import { appVersion, openProjectLink } from '@/update/app';
import { checkForUpdates, PROJECT_URL, useUpdate } from '@/update/check';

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
  const { pairRequest } = useLocalSearchParams<{ pairRequest?: string }>();
  const incoming = usePairingIntent((state) => state?.id === pairRequest ? state : null);
  const [manualPair, setManualPair] = useState(false);
  const [languageOpen, setLanguageOpen] = useState(false);
  const [languageMounted, setLanguageMounted] = useState(false);

  const [behaviorOpen, setBehaviorOpen] = useState(false);
  const [behaviorMounted, setBehaviorMounted] = useState(false);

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
            onPress={() => setManualPair(true)}
          />
        </Group>

        <Group label={t('settings.behavior')}>
          <Row
            first
            label={t('settings.sendWhileRunning')}
            detail={t(SEND_BEHAVIOR_LABELS[settings.sendBehavior])}
            onPress={() => {
              setBehaviorMounted(true);
              setBehaviorOpen(true);
            }}
          />
        </Group>

        <Group>
          <QuotaRow />
        </Group>

        <Group label={t('settings.appearance')}>
          <View style={[styles.themeRow]}>
            {(['system', 'light', 'dark'] as ThemeMode[]).map((m) => {
              const on = settings.theme === m;
              return (
                <Tap
                  key={m}
                  haptics={on ? false : 'selection'}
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
                if (v) haptic.toggleOn();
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
        <AboutGroup />
      </ScrollView>

      {hostMounted ? <HostSheet host={hostSheet} onClose={() => setHostSheet(null)} /> : null}
      {incoming || manualPair ? (
        <PairLinkSheet
          key={incoming?.id ?? 'manual'}
          intent={incoming?.intent}
          onClose={() => {
            if (incoming) dismissPairingIntent(incoming.id);
            setManualPair(false);
          }}
        />
      ) : null}
      {behaviorMounted ? (
        <Sheet visible={behaviorOpen} onClose={() => setBehaviorOpen(false)} title={t('settings.sendWhileRunning')}>
          <SheetSection>
            {SEND_BEHAVIORS.map((behavior) => (
              <SheetRow
                key={behavior}
                label={t(SEND_BEHAVIOR_LABELS[behavior])}
                description={t(SEND_BEHAVIOR_DETAILS[behavior])}
                selected={settings.sendBehavior === behavior}
                haptics="selection"
                onPress={() => {
                  updateSettings({ sendBehavior: behavior });
                  setBehaviorOpen(false);
                }}
              />
            ))}
          </SheetSection>
        </Sheet>
      ) : null}
      {languageMounted ? (
        <LanguageSheet
          visible={languageOpen}
          onClose={() => setLanguageOpen(false)}
          onSelect={(language) => {
            updateSettings({ language });
          }}
        />
      ) : null}
    </View>
  );
}

function AboutGroup() {
  const { t } = useTranslation();
  const update = useUpdate();
  const detail = update.status === 'available' ? t('about.available', { version: update.release.tag })
    : update.status === 'latest' ? t('about.latest')
    : update.status === 'failed' ? t('about.failed') : undefined;
  return (
    <Group label={t('about.title')}>
      <Row first label={t('about.version')} detail={appVersion === '0.0.0' ? t('about.development') : appVersion} />
      <Row
        label={t('about.check')}
        loading={update.status === 'checking'}
        detail={detail}
        onPress={() => {
          if (update.status === 'available') openProjectLink(update.release.url);
          else void checkForUpdates(appVersion);
        }}
      />
      <Row label={t('about.homepage')} onPress={() => openProjectLink(PROJECT_URL)} />
    </Group>
  );
}

function QuotaRow() {
  const { t } = useTranslation();
  const { quotas, loading, failed } = useSettingsQuota();
  const display = useApp((s) => s.settings.quotaDisplay);
  const summary = quotaSummary(quotas, display)
    .map((entry) => t('usage.summary', {
      ...entry,
      mode: t(display === 'used' ? 'usage.usedLabel' : 'usage.remainingLabel'),
    }))
    .join(' · ');
  return (
    <Row
      first
      label={t('usage.quota')}
      loading={loading}
      detail={loading ? undefined : summary || (failed ? t('usage.quotaFailed') : t('usage.quotaEmpty'))}
      onPress={() => router.push('/usage')}
    />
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

function Group({ label, children }: { label?: string; children: ReactNode }) {
  const { c } = useTheme();
  return (
    <View>
      {label ? <Text style={[type.caption, { color: c.textTertiary, marginLeft: 6, marginBottom: 8 }]}>{label}</Text> : null}
      <View style={[styles.group, { backgroundColor: c.surface, borderColor: c.border }]}>{children}</View>
    </View>
  );
}

function Row({
  leading,
  label,
  labelColor,
  detail,
  loading,
  first,
  onPress,
}: {
  leading?: ReactNode;
  label: string;
  labelColor?: string;
  detail?: string;
  loading?: boolean;
  first?: boolean;
  onPress?: () => void;
}) {
  const { c } = useTheme();
  return (
    <Tap
      highlight
      disabled={!onPress}
      scale={0.99}
      onPress={onPress}
      style={[styles.row, !first && { borderTopColor: c.border, borderTopWidth: StyleSheet.hairlineWidth }]}
    >
      {leading}
      <View style={{ flex: 1 }}>
        <Text style={[type.body, { color: labelColor ?? c.text }]}>{label}</Text>
        {detail ? <Text style={[type.caption, { color: c.textTertiary }]}>{detail}</Text> : null}
      </View>
      {loading ? <ActivityIndicator size="small" color={c.textTertiary} /> : null}
      {onPress && !loading ? <ChevronRight size={18} color={c.textTertiary} /> : null}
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
          haptics="selection"
          onPress={() => choose('system')}
        />
        {LANGUAGE_CODES.map((code) => (
          <SheetRow
            key={code}
            label={LANGUAGE_ENDONYMS[code]}
            selected={language === code}
            haptics="selection"
            onPress={() => choose(code)}
          />
        ))}
      </SheetSection>
    </Sheet>
  );
}

function PairLinkSheet({ intent, onClose }: {
  intent?: PairingIntent;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const { c } = useTheme();
  const incoming = intent && 'link' in intent ? intent : undefined;
  const [link, setLink] = useState(incoming?.link ?? '');
  // Opening the form starts a handshake, so require explicit confirmation even for valid intents.
  const [step, setStep] = useState<'link' | 'pair'>('link');
  const [linkError, setLinkError] = useState<string | null>(intent && 'error' in intent ? t(errorKey(intent.error)) : null);
  const pairing = step === 'pair';
  const form = usePairingForm({
    visible: pairing,
    link: pairing ? link : null,
    onClose,
    onSuccess: () => {
      haptic.confirm();
      onClose();
      toast(t('host.added'));
    },
  });

  const next = () => {
    try {
      parsePairingLink(link);
      setLinkError(null);
      setStep('pair');
    } catch (error) {
      haptic.reject();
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
    setLink(value);
    setLinkError(null);
  };

  return (
    <Sheet
      visible
      onClose={pairing ? form.cancel : onClose}
      title={pairing ? t('host.found') : t('host.addByLink')}
    >
      {pairing ? (
        <PairingPanel form={form} link={link} />
      ) : (
        <View style={{ gap: 12, paddingHorizontal: 4, paddingBottom: 4 }}>
          {incoming && link === incoming.link ? (
            <View style={{ gap: 4 }}>
              <Text style={[type.bodySmall, { color: c.text }]}>{t('pairing.serverId')} · {incoming.serverId}</Text>
              <Text style={[type.bodySmall, { color: c.text }]}>{t('pairing.relay')} · {incoming.relay}</Text>
            </View>
          ) : (
            <Text style={[type.bodySmall, { color: c.textSecondary, textAlign: 'center' }]}>{t('pairing.instruction')}</Text>
          )}
          <View style={[styles.linkBox, { backgroundColor: c.elevated }]}>
            <TextInput
              autoFocus={!intent}
              value={link}
              onChangeText={(value) => {
                setLink(value);
                setLinkError(null);
              }}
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
            <Tap onPress={paste} style={[styles.pasteBtn, { backgroundColor: c.surface }]}>
              <Text style={[type.caption, { color: c.accent, fontWeight: '600' }]}>{t('common.paste')}</Text>
            </Tap>
          </View>
          {linkError ? <Text style={[type.bodySmall, { color: c.danger, textAlign: 'center' }]}>{linkError}</Text> : null}
          <Tap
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

function HostDetails({ host }: { host: Host }) {
  const { t } = useTranslation();
  const { c } = useTheme();
  const hostname = connectionPool.getClient(host.id)?.getLastServerInfoMessage()?.hostname?.trim();
  const details = [
    [t('host.name'), host.name || t('host.default')],
    [t('host.status'), host.online ? t('host.online') : t('host.offline')],
    [t('host.platform'), t(`host.platforms.${host.platform}`)],
    [t('pairing.relay'), host.relay],
  ];
  if (hostname) details.push([t('host.hostname'), hostname]);

  return (
    <View style={[styles.details, { borderBottomColor: c.border }]}>
      {details.map(([label, value]) => (
        <View key={label} style={styles.detail}>
          <Text style={[type.bodySmall, { color: c.textSecondary }]}>{label}</Text>
          <Text style={[type.bodySmall, styles.detailValue, { color: c.text }]}>{value}</Text>
        </View>
      ))}
      <Tap
        accessibilityHint={t('common.copy')}
        style={styles.detail}
        onPress={() => {
          void Clipboard.setStringAsync(host.id)
            .then((copied) => {
              if (copied) haptic.confirm();
              toast(t(copied ? 'common.copied' : 'common.copyFailed'));
            })
            .catch(() => toast(t('common.copyFailed')));
        }}
      >
        <Text style={[type.bodySmall, { color: c.textSecondary }]}>{t('pairing.serverId')}</Text>
        <Text style={[type.bodySmall, styles.detailValue, { color: c.text }]}>{host.id}</Text>
        <Copy size={16} color={c.textSecondary} />
      </Tap>
    </View>
  );
}

function HostSheet({ host: target, onClose }: { host: Host | null; onClose: () => void }) {
  const { t } = useTranslation();
  const { c } = useTheme();
  // Keep content during dismissal and reset to the menu on reopen.
  const [lastHost, setLastHost] = useState(target);
  const [prev, setPrev] = useState(target);
  const host = useApp((s) => s.hosts.find((h) => h.id === target?.id)) ?? target ?? lastHost;
  const [name, setName] = useState<string | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [saving, setSaving] = useState(false);
  if (target !== prev) {
    setPrev(target);
    if (target) {
      setLastHost(target);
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
      haptic.confirm();
      close();
    } catch {
      toast(t('host.renameFailed'));
    } finally {
      setSaving(false);
    }
  };
  return (
    <Sheet
      visible={!!target}
      onClose={close}
      title={name !== null ? t('common.rename') : confirm ? t('host.deleteTitle') : t('host.details')}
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
          <Tap disabled={saving} onPress={() => setConfirm(false)} style={[styles.primary, { backgroundColor: c.elevated }]}>
            <Text style={[type.body, { color: c.text, fontWeight: '600' }]}>{t('common.cancel')}</Text>
          </Tap>
          <Tap
            disabled={saving}
            onPress={() => {
              if (!host || saving) return;
              setSaving(true);
              void connectionPool.removeHost(host.id)
                .then((removed) => {
                  if (!removed) throw new Error('host_not_found');
                  haptic.confirm();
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
          {host ? <HostDetails host={host} /> : null}
          <SheetRow icon={Pencil} label={t('common.rename')} onPress={() => setName(host?.name ?? '')} />
          <SheetRow icon={Trash2} label={t('common.delete')} danger onPress={() => setConfirm(true)} />
        </>
      )}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  details: { gap: 14, padding: 12, marginBottom: 8, borderBottomWidth: StyleSheet.hairlineWidth },
  detail: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  detailValue: { flex: 1, textAlign: 'right' },
  group: { borderRadius: radius.lg, borderWidth: StyleSheet.hairlineWidth, overflow: 'hidden' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 58, paddingHorizontal: 16, paddingVertical: 8 },
  themeRow: { flexDirection: 'row', gap: 8, padding: 12 },
  themeBtn: { flex: 1, minHeight: 40, paddingHorizontal: 10, paddingVertical: 8, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center' },
  input: { borderRadius: radius.md, paddingHorizontal: 14, height: 50 },
  linkBox: { flexDirection: 'row', alignItems: 'center', borderRadius: radius.md, paddingLeft: 14, paddingRight: 8, height: 50, gap: 8 },
  linkInput: { flex: 1, paddingVertical: 0 },
  pasteBtn: { paddingHorizontal: 12, height: 34, borderRadius: radius.sm, alignItems: 'center', justifyContent: 'center' },
  primary: { height: 48, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center' },
});
