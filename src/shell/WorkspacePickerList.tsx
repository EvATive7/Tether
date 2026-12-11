import { FolderOpen } from 'lucide-react-native';
import { useCallback, useMemo, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { FlatList } from 'react-native-gesture-handler';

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
 * 避免电脑上有上百个工作区时点开弹层同步挂载导致卡顿。
 */
export function WorkspacePickerList({ hostId, selectedId, maxHeight = 270, onSelect }: Props) {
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

  const loadMore = useCallback(() => {
    setLimit((current) => (current < sorted.length ? Math.min(sorted.length, current + WORKSPACE_PAGE_SIZE) : current));
  }, [sorted.length]);

  const renderItem = useCallback(
    ({ item }: { item: Workspace }) => (
      <SheetRow
        icon={FolderOpen}
        label={item.name}
        description={item.path}
        selected={item.id === selectedId}
        onPress={() => onSelect(item)}
      />
    ),
    [selectedId, onSelect],
  );

  if (sorted.length === 0) {
    return (
      <View style={styles.empty}>
        <Text style={[type.bodySmall, { color: c.textTertiary }]}>这台电脑暂无可用工作区</Text>
      </View>
    );
  }

  return (
    <View style={{ maxHeight }}>
      <FlatList
        data={visible}
        keyExtractor={(item) => item.id}
        renderItem={renderItem}
        nestedScrollEnabled
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator
        initialNumToRender={10}
        maxToRenderPerBatch={10}
        windowSize={5}
        onEndReached={hasMore ? loadMore : undefined}
        onEndReachedThreshold={0.35}
        ListFooterComponent={
          hasMore ? (
            <Text style={[type.caption, styles.footer, { color: c.textTertiary }]}>
              已显示 {visible.length} / {sorted.length}，继续下滑加载更多
            </Text>
          ) : undefined
        }
      />
    </View>
  );
}

const styles = StyleSheet.create({
  empty: { paddingVertical: 16, alignItems: 'center' },
  footer: { textAlign: 'center', paddingVertical: 10 },
});
