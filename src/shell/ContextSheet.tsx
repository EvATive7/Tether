import { router } from 'expo-router';
import { FolderOpen, Laptop, Monitor, Settings2 } from 'lucide-react-native';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { paseoDataRuntime } from '@/paseo/data-runtime';
import { useApp } from '@/store/app';
import type { Host } from '@/types';
import { useTheme } from '@/theme';
import { Sheet, SheetSection } from '@/ui/Sheet';
import { SheetRow } from '@/ui/SheetRow';
import { toast } from '@/ui/Toast';

type Props = { visible: boolean; onClose: () => void };

/** 选择电脑与工作区。同一时间只在一个电脑的一个工作区里工作。 */
export function ContextSheet({ visible, onClose }: Props) {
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

  const wsList = workspaces.filter((w) => w.hostId === pickedHost);
  const currentWs = pickedHost === hostId ? workspaceByHost[hostId] : undefined;

  return (
    <Sheet visible={visible} onClose={onClose}>
      <SheetSection label="电脑">
        {hosts.map((h) => (
          <SheetRow
            key={h.id}
            leading={<HostIcon host={h} />}
            label={h.name}
            description={h.online ? `在线 · ${h.relay}` : '离线'}
            disabled={!h.online}
            selected={h.id === pickedHost}
            onPress={() => setPickedHost(h.id)}
          />
        ))}
      </SheetSection>
      <SheetSection label="工作区">
        {wsList.map((w) => (
          <SheetRow
            key={w.id}
            icon={FolderOpen}
            label={w.name}
            description={w.path}
            selected={w.id === currentWs}
            onPress={() => {
              setContext(pickedHost, w.id);
              void paseoDataRuntime.persistWorkspace(pickedHost, w.id).catch(() => toast('默认工作区保存失败'));
              onClose();
            }}
          />
        ))}
      </SheetSection>
      <View style={[styles.divider, { backgroundColor: c.border }]} />
      <SheetRow
        icon={Settings2}
        label="管理电脑"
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
  const host = useApp((s) => s.hosts.find((h) => h.id === s.hostId));
  const ws = useApp((s) => s.workspaces.find((w) => w.id === s.workspaceByHost[s.hostId]));
  const label = host ? (ws ? `${host.name} · ${ws.name}` : host.name) : '未连接电脑';
  return { host, ws, label };
}

const styles = StyleSheet.create({
  divider: { height: StyleSheet.hairlineWidth, marginVertical: 8, marginHorizontal: 12 },
  dot: { position: 'absolute', right: -3, bottom: -2, width: 9, height: 9, borderRadius: 5, borderWidth: 2 },
});

