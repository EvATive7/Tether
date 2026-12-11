import FolderOpen from 'lucide-react-native/icons/folder-open';
import { useMemo, useState } from 'react';
import { type NativeScrollEvent, type NativeSyntheticEvent, StyleSheet, Text, View } from 'react-native';
import { ScrollView } from 'react-native-gesture-handler';
import { useTranslation } from 'react-i18next';

import { useApp } from '@/store/app';
import { type, useTheme } from '@/theme';
import type { Workspace } from '@/types';
import { SheetRow } from '@/ui/SheetRow';
import { sortWorkspacesForHost, WORKSPACE_PAGE_SIZE } from './workspace-sort';

type Props = {
  hostId: string;
  selectedId?: string;
  maxHeight?: number;
  onSelect: (workspace: Workspace) => void;
};

/**
 * 限高可内滑的工作区列表：按最后使用时间倒序，初始只渲染首屏 20 条，滑到底分页追加。
 * 使用带 nestedScrollEnabled 的 ScrollView + 触底分页，避免 FlatList 嵌在 Sheet ScrollView 内触发 VirtualizedList 嵌套报错。
 */
export function WorkspacePickerList({ hostId, selectedId, maxHeight = 270, onSelect }: Props) {
  const { t } = useTranslation();
  const { c } = useTheme();
  const workspaces = useApp((s) => s.workspaces);
  const conversations = useApp((s) => s.conversations);
  const workspaceUsedAt = useApp((s) => s.workspaceUsedAt);

  const sorted = useMemo(
    () => sortWorkspacesForHost(workspaces, hostId, conversations, workspaceUsedAt, selectedId),
    [workspaces, hostId, conversations, workspaceUsedAt, selectedId],
  );

  const [limit, setLimit] = useState(WORKSPACE_PAGE_SIZE);
  const [prevHost, setPrevHost] = useState(hostId);
  if (hostId !== prevHost) {
    setPrevHost(hostId);
    setLimit(WORKSPACE_PAGE_SIZE);
  }

  const visible = useMemo(() => sorted.slice(0, limit), [sorted, limit]);
  const hasMore = visible.length < sorted.length;

  const handleScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    if (!hasMore) return;
    const { contentOffset, layoutMeasurement, contentSize } = e.nativeEvent;
    if (contentOffset.y + layoutMeasurement.height >= contentSize.height - 80) {
      setLimit((current) => (current < sorted.length ? Math.min(sorted.length, current + WORKSPACE_PAGE_SIZE) : current));
    }
  };

  if (sorted.length === 0) {
    return (
      <View style={styles.empty}>
        <Text style={[type.bodySmall, { color: c.textTertiary }]}>{t('workspace.empty')}</Text>
      </View>
    );
  }

  return (
    <ScrollView
      style={{ maxHeight }}
      nestedScrollEnabled
      keyboardShouldPersistTaps="handled"
      showsVerticalScrollIndicator
      onScroll={hasMore ? handleScroll : undefined}
      scrollEventThrottle={100}
    >
      {visible.map((item) => (
        <SheetRow
          key={item.id}
          icon={FolderOpen}
          label={item.name}
          description={item.path}
          selected={item.id === selectedId}
          onPress={() => onSelect(item)}
        />
      ))}
      {hasMore ? (
        <Text style={[type.caption, styles.footer, { color: c.textTertiary }]}>
          {t('workspace.pagination', { shown: visible.length, total: sorted.length })}
        </Text>
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  empty: { paddingVertical: 16, alignItems: 'center' },
  footer: { textAlign: 'center', paddingVertical: 10 },
});
