import FolderOpen from 'lucide-react-native/icons/folder-open';
import Pin from 'lucide-react-native/icons/pin';
import { useMemo, useState } from 'react';
import { FlatList, StyleSheet, Text } from 'react-native';
import { useTranslation } from 'react-i18next';

import { sortWorkspacesForHost, WORKSPACE_PAGE_SIZE } from '@/domain/workspace-sort';
import { paseoDataRuntime } from '@/paseo/data-runtime';
import { useApp } from '@/store/app';
import { type, useTheme } from '@/theme';
import type { Workspace } from '@/types';
import { haptic } from '@/ui/haptics';
import { SheetRow } from '@/ui/SheetRow';

type Props = {
  hostId: string;
  selectedId?: string;
  onSelect: (workspace: Workspace) => void;
  onOpenMenu: (workspace: Workspace) => void;
};

export function WorkspacePickerList({ hostId, selectedId, onSelect, onOpenMenu }: Props) {
  const { t } = useTranslation();
  const { c } = useTheme();
  const online = useApp((s) => s.hosts.find((host) => host.id === hostId)?.online);
  const hasMenu = online && (paseoDataRuntime.supportsWorkspacePinning(hostId) || paseoDataRuntime.supportsWorkspaceManagement(hostId));
  const workspaces = useApp((s) => s.workspaces);
  const conversations = useApp((s) => s.conversations);
  const workspaceUsedAt = useApp((s) => s.workspaceUsedAt);

  const sorted = useMemo(
    () => sortWorkspacesForHost(workspaces, hostId, conversations, workspaceUsedAt, selectedId),
    [workspaces, hostId, conversations, workspaceUsedAt, selectedId],
  );
  const [limit, setLimit] = useState(WORKSPACE_PAGE_SIZE);
  const visible = useMemo(() => sorted.slice(0, limit), [sorted, limit]);
  const hasMore = visible.length < sorted.length;

  return (
    <FlatList
      style={styles.list}
      data={visible}
      initialNumToRender={8}
      maxToRenderPerBatch={4}
      windowSize={5}
      keyExtractor={(item) => item.id}
      onEndReached={hasMore ? () => setLimit((current) => current + WORKSPACE_PAGE_SIZE) : undefined}
      onEndReachedThreshold={0.2}
      renderItem={({ item }) => (
        <SheetRow
          icon={FolderOpen}
          label={item.name}
          description={item.path}
          selected={item.id === selectedId}
          haptics="selection"
          trailing={item.pinnedAt ? <Pin size={15} color={c.textTertiary} /> : null}
          onPress={() => onSelect(item)}
          onLongPress={hasMenu ? () => {
            haptic.longPress();
            onOpenMenu(item);
          } : undefined}
          accessibilityHint={hasMenu ? t('workspace.menuHint') : undefined}
        />
      )}
      ListEmptyComponent={
        <Text style={[type.bodySmall, styles.empty, { color: c.textTertiary }]}>{t('workspace.empty')}</Text>
      }
      ListFooterComponent={hasMore ? (
        <Text style={[type.caption, styles.footer, { color: c.textTertiary }]}>
          {t('workspace.pagination', { shown: visible.length, total: sorted.length })}
        </Text>
      ) : undefined}
    />
  );
}

const styles = StyleSheet.create({
  list: { flex: 1 },
  empty: { paddingVertical: 16, textAlign: 'center' },
  footer: { textAlign: 'center', paddingVertical: 10 },
});
