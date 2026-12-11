import { router } from 'expo-router';
import Laptop from 'lucide-react-native/icons/laptop';
import Monitor from 'lucide-react-native/icons/monitor';
import Settings2 from 'lucide-react-native/icons/settings-2';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { paseoDataRuntime } from '@/paseo/data-runtime';
import { useApp } from '@/store/app';
import type { Host } from '@/types';
import { useTheme } from '@/theme';
import { Sheet, SheetSection } from '@/ui/Sheet';
import { SheetRow } from '@/ui/SheetRow';
import { toast } from '@/ui/Toast';
import { WorkspacePickerList } from './WorkspacePickerList';

type Props = { visible: boolean; onClose: () => void };

/** 选择电脑与工作区。同一时间只在一个电脑的一个工作区里工作。 */
export function ContextSheet({ visible, onClose }: Props) {
  const { t } = useTranslation();
  const { c } = useTheme();
  const hosts = useApp((s) => s.hosts);
  const workspaces = useApp((s) => s.workspaces);
  const hostId = useApp((s) => s.hostId);
  const workspaceByHost = useApp((s) => s.workspaceByHost);
  const setContext = useApp((s) => s.setContext);
  const [pickedHost, setPickedHost] = useState(hostId);
  const [wasVisible, setWasVisible] = useState(visible);
  if (visible !== wasVisible) {
    setWasVisible(visible);
    if (visible) setPickedHost(hostId);
  }

  const wsCount = workspaces.filter((w) => w.hostId === pickedHost).length;
  const currentWs = pickedHost === hostId ? workspaceByHost[hostId] : workspaceByHost[pickedHost];

  return (
    <Sheet visible={visible} onClose={onClose} disableBodyPan={wsCount > 4}>
      <SheetSection label={t('context.computers')}>
        {hosts.map((h) => (
          <SheetRow
            key={h.id}
            leading={<HostIcon host={h} />}
            label={h.name || t('host.default')}
            description={h.online ? t('host.onlineDetail', { relay: h.relay }) : t('host.offline')}
            disabled={!h.online}
            selected={h.id === pickedHost}
            onPress={() => setPickedHost(h.id)}
          />
        ))}
      </SheetSection>
      <SheetSection label={t('context.workspaces')}>
        <WorkspacePickerList
          hostId={pickedHost}
          selectedId={currentWs}
          maxHeight={260}
          onSelect={(w) => {
            setContext(pickedHost, w.id);
            void paseoDataRuntime.persistWorkspace(pickedHost, w.id).catch(() => toast(t('host.defaultWorkspaceFailed')));
            onClose();
          }}
        />
      </SheetSection>
      <View style={[styles.divider, { backgroundColor: c.border }]} />
      <SheetRow
        icon={Settings2}
        label={t('host.manage')}
        onPress={() => {
          onClose();
          router.push('/settings');
        }}
      />
    </Sheet>
  );
}

/** `ring` 是在线状态点外圈的颜色，应与图标所在的底色一致。 */
export function HostIcon({ host, size = 20, ring }: { host: Host; size?: number; ring?: string }) {
  const { c } = useTheme();
  const Icon = host.platform === 'mac' ? Laptop : Monitor;
  return (
    <View>
      <Icon size={size} color={host.online ? c.textSecondary : c.textTertiary} strokeWidth={1.8} />
      <View style={[styles.dot, { backgroundColor: host.online ? c.online : c.offline, borderColor: ring ?? c.surface }]} />
    </View>
  );
}

export function useContextLabel() {
  const { t } = useTranslation();
  const host = useApp((s) => s.hosts.find((h) => h.id === s.hostId));
  const ws = useApp((s) => s.workspaces.find((w) => w.id === s.workspaceByHost[s.hostId]));
  if (!host) return { host, ws, label: t('host.notConnected') };
  const name = host.name || t('host.default');
  return { host, ws, label: ws ? `${name} · ${ws.name}` : name };
}

const styles = StyleSheet.create({
  divider: { height: StyleSheet.hairlineWidth, marginVertical: 8, marginHorizontal: 12 },
  dot: { position: 'absolute', right: -3, bottom: -2, width: 9, height: 9, borderRadius: 5, borderWidth: 2 },
});

