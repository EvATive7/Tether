import { router } from 'expo-router';
import Plus from 'lucide-react-native/icons/plus';
import QrCode from 'lucide-react-native/icons/qr-code';
import { useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { paseoDataRuntime } from '@/paseo/data-runtime';
import { HostIcon } from '@/shell/HostIcon';
import { WorkspaceMenu } from '@/shell/WorkspaceMenu';
import { WorkspacePickerList } from '@/shell/WorkspacePickerList';
import { useApp } from '@/store/app';
import { type, useTheme } from '@/theme';
import type { Workspace } from '@/types';
import { ScreenHeader } from '@/ui/ScreenHeader';
import { SheetRow } from '@/ui/SheetRow';
import { Tap } from '@/ui/Tap';
import { toast } from '@/ui/Toast';

export default function ContextScreen() {
  const { t } = useTranslation();
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const hosts = useApp((s) => s.hosts);
  const hostId = useApp((s) => s.hostId);
  const setContext = useApp((s) => s.setContext);
  const [pickedHost, setPickedHost] = useState(hostId);
  const host = hosts.find((h) => h.id === pickedHost) ?? hosts.find((h) => h.id === hostId);
  const selectedId = useApp((s) => host ? s.workspaceByHost[host.id] : undefined);
  const [menuFor, setMenuFor] = useState<Workspace | null>(null);

  return (
    <View style={styles.root}>
      <ScreenHeader title={t('context.title')} />
      <View style={[styles.content, { paddingBottom: insets.bottom }]}>
        <Text style={[styles.heading, { color: c.textTertiary }]}>{t('context.computers')}</Text>
        {hosts.length === 0 ? (
          <SheetRow icon={QrCode} label={t('host.addByScan')} onPress={() => router.push('/scan')} />
        ) : (
          <ScrollView style={styles.computers}>
            {hosts.map((h) => (
              <SheetRow
                key={h.id}
                leading={<HostIcon host={h} ring={c.bg} />}
                label={h.name || t('host.default')}
                description={h.online ? t('host.onlineDetail', { relay: h.relay }) : t('host.offline')}
                disabled={!h.online}
                selected={h.id === host?.id}
                haptics="selection"
                onPress={() => setPickedHost(h.id)}
              />
            ))}
          </ScrollView>
        )}
        {host ? (
          <>
            <View style={styles.workspaceHeader}>
              <Text style={[type.caption, { color: c.textTertiary, flex: 1 }]}>{t('context.workspaces')}</Text>
              {host.online && paseoDataRuntime.workspaceAccess(host.id).open ? (
                <Tap
                  style={styles.add}
                  accessibilityLabel={t('newWorkspace.title')}
                  onPress={() => router.push({ pathname: '/new-workspace', params: { hostId: host.id } })}
                >
                  <Plus size={21} color={c.accent} />
                </Tap>
              ) : null}
            </View>
            <WorkspacePickerList
              key={host.id}
              hostId={host.id}
              selectedId={selectedId}
              onSelect={(w) => {
                setContext(host.id, w.id);
                void paseoDataRuntime.persistWorkspace(host.id, w.id).catch(() => toast(t('workspace.saveFailed')));
                router.back();
              }}
              onOpenMenu={setMenuFor}
            />
          </>
        ) : null}
      </View>
      <WorkspaceMenu workspace={menuFor} onClose={() => setMenuFor(null)} />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  content: { flex: 1, paddingHorizontal: 12 },
  heading: { ...type.caption, marginLeft: 12, marginTop: 16, marginBottom: 6 },
  computers: { flexGrow: 0, maxHeight: '40%' },
  workspaceHeader: { flexDirection: 'row', alignItems: 'center', minHeight: 44, paddingLeft: 12 },
  add: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
});
