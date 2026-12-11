import { FlashList } from '@shopify/flash-list';
import { router, useIsFocused } from 'expo-router';
import { Archive, ChevronDown, Pencil, Search, Settings, SquarePen, X } from 'lucide-react-native';
import { useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';
import { useStoreWithEqualityFn } from 'zustand/traditional';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Dot } from '@/chat/Rows';
import { paseoDataRuntime } from '@/paseo/data-runtime';
import type { UndoableAction } from '@/ui/undoable-action';
import { scheduleUndoableAction } from '@/ui/undoable-action';
import { useApp } from '@/store/app';
import type { Conversation } from '@/types';
import { radius, type, useTheme } from '@/theme';
import { haptic } from '@/ui/haptics';
import { dismissKeyboard, withKeyboardDismiss } from '@/ui/keyboard';
import { Sheet } from '@/ui/Sheet';
import { SheetRow } from '@/ui/SheetRow';
import { Tap } from '@/ui/Tap';
import { toast } from '@/ui/Toast';
import { ContextSheet, HostIcon, useContextLabel } from './ContextSheet';
import { useDrawer } from './DrawerShell';

type Item = { type: 'header'; key: string; label: string } | { type: 'conv'; key: string; conv: Conversation };

/** 会话目录相等性：只看列表用得到的元数据，忽略 items（流式输出不会触发侧边栏渲染）。 */
function sameConversationDirectory(left: Record<string, Conversation>, right: Record<string, Conversation>): boolean {
  if (left === right) return true;
  const keys = Object.keys(left);
  if (keys.length !== Object.keys(right).length) return false;
  for (const key of keys) {
    const a = left[key]!;
    const b = right[key];
    if (!b) return false;
    if (a.title !== b.title
      || a.updatedAt !== b.updatedAt
      || a.status !== b.status
      || a.workspaceId !== b.workspaceId
      || a.hostId !== b.hostId) return false;
  }
  return true;
}

export function DrawerContent() {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const drawer = useDrawer();
  const focused = useIsFocused();
  // 侧边栏只关心会话元数据：timeline 分片更新会换掉会话对象，但元数据没变就不重渲染列表。
  const conversations = useStoreWithEqualityFn(useApp, (s) => s.conversations, sameConversationDirectory);
  const hostId = useApp((s) => s.hostId);
  const wsId = useApp((s) => s.workspaceByHost[s.hostId]);
  const activeId = useApp((s) => s.activeId);
  const open = useApp((s) => s.open);
  const { host, label } = useContextLabel();
  const [query, setQuery] = useState('');
  const [ctxOpen, setCtxOpen] = useState(false);
  const [menuFor, setMenuFor] = useState<Conversation | null>(null);

  const data = useMemo<Item[]>(() => {
    const q = query.trim().toLowerCase();
    const list = Object.values(conversations)
      .filter((cv) => cv.hostId === hostId && cv.workspaceId === wsId)
      .filter((cv) => !q || cv.title.toLowerCase().includes(q))
      .sort((a, b) => b.updatedAt - a.updatedAt);
    const out: Item[] = [];
    let last = '';
    for (const cv of list) {
      const g = bucket(cv.updatedAt);
      if (g !== last) {
        out.push({ type: 'header', key: `h-${g}`, label: g });
        last = g;
      }
      out.push({ type: 'conv', key: cv.id, conv: cv });
    }
    return out;
  }, [conversations, hostId, wsId, query]);

  const go = (id: string | null) => {
    open(id);
    drawer.close();
  };

  return (
    <View style={[styles.root, { paddingTop: insets.top + 6, paddingBottom: insets.bottom }]}>
      {/* 当前电脑与工作区 */}
      <Tap haptics="tap" onPress={withKeyboardDismiss(() => setCtxOpen(true))} style={[styles.ctx, { backgroundColor: c.elevated }]}>
        {host ? <HostIcon host={host} size={18} ring={c.elevated} /> : null}
        <Text numberOfLines={1} style={[type.bodySmall, { color: c.text, fontWeight: '600', flex: 1 }]}>
          {label}
        </Text>
        <ChevronDown size={16} color={c.textTertiary} />
      </Tap>

      {/* 搜索 */}
      <View style={[styles.search, { backgroundColor: c.elevated }]}>
        <Search size={17} color={c.textTertiary} />
        <TextInput
          value={query}
          onChangeText={setQuery}
          placeholder="搜索对话"
          placeholderTextColor={c.textTertiary}
          style={[type.bodySmall, styles.searchInput, { color: c.text }]}
          cursorColor={c.accent}
          selectionColor={c.selection}
          selectionHandleColor={c.accent}
          returnKeyType="search"
        />
        {query ? (
          <Tap onPress={() => setQuery('')} hitSlop={10} accessibilityLabel="清除搜索">
            <X size={16} color={c.textTertiary} />
          </Tap>
        ) : null}
      </View>

      <Tap highlight scale={0.98} haptics="tap" onPress={() => go(null)} style={styles.newChat}>
        <SquarePen size={19} color={c.text} strokeWidth={1.9} />
        <Text style={[type.body, { color: c.text, fontWeight: '600' }]}>新对话</Text>
      </Tap>

      <View style={styles.list}>
        <FlashList
          data={data}
          keyExtractor={(i) => i.key}
          getItemType={(i) => i.type}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
          contentContainerStyle={{ paddingBottom: 12 }}
          ListEmptyComponent={
            <Text style={[type.bodySmall, styles.emptyText, { color: c.textTertiary }]}>
              {!host ? '还没有连接电脑' : query ? '没有匹配的对话' : '这个工作区还没有对话'}
            </Text>
          }
          renderItem={({ item }) =>
            item.type === 'header' ? (
              <Text style={[type.caption, styles.section, { color: c.textTertiary }]}>{item.label}</Text>
            ) : (
              <ConvRow
                conv={item.conv}
                active={item.conv.id === activeId}
                drawerOpen={drawer.isOpen && focused}
                onPress={() => go(item.conv.id)}
                onLongPress={() => {
                  dismissKeyboard();
                  haptic.tap();
                  setMenuFor(item.conv);
                }}
              />
            )
          }
        />
      </View>

      <View style={[styles.footer, { borderTopColor: c.border }]}>
        <Tap highlight scale={0.98} haptics="tap" onPress={withKeyboardDismiss(() => router.push('/settings'))} style={styles.footerBtn}>
          <Settings size={19} color={c.textSecondary} strokeWidth={1.9} />
          <Text style={[type.bodySmall, { color: c.textSecondary }]}>设置</Text>
        </Tap>
      </View>

      <ContextSheet visible={ctxOpen} onClose={() => setCtxOpen(false)} />
      <ConvMenu conv={menuFor} onClose={() => setMenuFor(null)} />
    </View>
  );
}

function ConvRow({
  conv,
  active,
  drawerOpen,
  onPress,
  onLongPress,
}: {
  conv: Conversation;
  active: boolean;
  drawerOpen: boolean;
  onPress: () => void;
  onLongPress: () => void;
}) {
  const { c } = useTheme();
  return (
    <Tap
      highlight
      scale={0.985}
      onPress={onPress}
      onLongPress={onLongPress}
      delayLongPress={350}
      style={[styles.row, active && { backgroundColor: c.pressed }]}
    >
      <Text numberOfLines={1} style={[type.body, { color: c.text, flex: 1, fontWeight: active ? '600' : '400' }]}>
        {conv.title}
      </Text>
      {conv.status === 'running' ? <Dot color={c.accent} active={drawerOpen} /> : null}
      {conv.status === 'permission' ? (
        <View style={[styles.badge, { backgroundColor: c.warnSoft }]}>
          <Text style={[type.micro, { color: c.warn, fontWeight: '600' }]}>待批准</Text>
        </View>
      ) : null}
    </Tap>
  );
}

const ARCHIVE_COMMIT_DELAY_MS = 4_200;

function ConvMenu({ conv: target, onClose }: { conv: Conversation | null; onClose: () => void }) {
  const { c } = useTheme();
  const pendingArchive = useRef<UndoableAction | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  // 关闭动画期间保留上一次的内容，避免弹层在滑出时标题消失、内容跳变
  const [conv, setConv] = useState(target);
  const [prev, setPrev] = useState(target);
  if (target !== prev) {
    setPrev(target);
    if (target) {
      setConv(target);
      setEditing(null);
    }
  }

  useEffect(() => () => {
    const action = pendingArchive.current;
    pendingArchive.current = null;
    action?.commitNow();
  }, []);

  const close = () => onClose();
  const saveRename = async () => {
    if (!conv || !editing?.trim() || saving) return;
    setSaving(true);
    try {
      await paseoDataRuntime.renameConversation(conv.id, editing.trim());
      close();
    } catch {
      toast('重命名失败，请检查连接后重试');
    } finally {
      setSaving(false);
    }
  };

  const deferArchive = (conversation: Conversation) => {
    pendingArchive.current?.commitNow();
    let action: UndoableAction;
    action = scheduleUndoableAction(conversation, {
      delayMs: ARCHIVE_COMMIT_DELAY_MS,
      onCommit: async (value) => {
        if (pendingArchive.current === action) pendingArchive.current = null;
        try {
          await paseoDataRuntime.commitArchiveConversation(value);
        } catch {
          toast('归档失败，请检查连接');
        }
      },
      onUndo: (value) => {
        if (pendingArchive.current === action) pendingArchive.current = null;
        paseoDataRuntime.restoreArchivedConversation(value);
      },
    });
    pendingArchive.current = action;
    toast('4 秒内可撤销归档', { label: '撤销', run: () => { action.undo(); } });
  };

  return (
    <Sheet visible={!!target} onClose={close} title={editing !== null ? '重命名' : conv?.title}>
      {editing !== null ? (
        <View style={{ gap: 12, paddingHorizontal: 4, paddingBottom: 4 }}>
          <TextInput
            autoFocus
            value={editing}
            onChangeText={setEditing}
            selectTextOnFocus
            style={[type.body, styles.renameInput, { color: c.text, backgroundColor: c.elevated }]}
            cursorColor={c.accent}
            selectionColor={c.selection}
            selectionHandleColor={c.accent}
            onSubmitEditing={() => void saveRename()}
            returnKeyType="done"
          />
          <Tap
            haptics="light"
            disabled={!editing.trim() || saving}
            onPress={() => void saveRename()}
            style={[styles.saveBtn, { backgroundColor: c.ink, opacity: editing.trim() && !saving ? 1 : 0.35 }]}
          >
            {saving ? <Text style={[type.body, { color: c.onInk }]}>保存中…</Text> : <Text style={[type.body, { color: c.onInk, fontWeight: '600' }]}>保存</Text>}
          </Tap>
        </View>
      ) : (
        <>
          <SheetRow icon={Pencil} label="重命名" onPress={() => setEditing(conv?.title ?? '')} />
          <SheetRow
            icon={Archive}
            label="归档"
            onPress={() => {
              if (!conv) return;
              const removed = paseoDataRuntime.beginArchiveConversation(conv.id);
              close();
              if (removed) deferArchive(removed);
            }}
          />
        </>
      )}
    </Sheet>
  );
}

function bucket(ts: number) {
  const d = new Date(ts);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  // 四舍五入：跨夏令时那天相差的不是整 24 小时
  const diff = Math.round((today.getTime() - new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()) / 86_400_000);
  if (diff <= 0) return '今天';
  if (diff === 1) return '昨天';
  if (diff < 7) return '过去 7 天';
  if (diff < 30) return '过去 30 天';
  return d.getFullYear() === today.getFullYear() ? `${d.getMonth() + 1} 月` : `${d.getFullYear()} 年 ${d.getMonth() + 1} 月`;
}

const styles = StyleSheet.create({
  root: { flex: 1, paddingHorizontal: 12 },
  ctx: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    height: 44,
    borderRadius: radius.md,
    paddingHorizontal: 12,
  },
  search: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    height: 40,
    borderRadius: radius.md,
    paddingHorizontal: 12,
    marginTop: 10,
  },
  searchInput: { flex: 1, paddingVertical: 0 },
  newChat: { flexDirection: 'row', alignItems: 'center', gap: 12, height: 46, paddingHorizontal: 10, marginTop: 8, borderRadius: radius.md },
  list: { flex: 1 },
  section: { paddingHorizontal: 10, paddingTop: 16, paddingBottom: 6 },
  emptyText: { textAlign: 'center', marginTop: 40 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, height: 44, paddingHorizontal: 10, borderRadius: radius.md },
  badge: { paddingHorizontal: 7, paddingVertical: 2, borderRadius: radius.pill },
  footer: { borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 6, paddingBottom: 6 },
  footerBtn: { flexDirection: 'row', alignItems: 'center', gap: 12, height: 44, paddingHorizontal: 10, borderRadius: radius.md },
  renameInput: { borderRadius: radius.md, paddingHorizontal: 14, height: 50 },
  saveBtn: { height: 48, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center' },
});
