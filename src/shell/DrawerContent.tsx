import { FlashList } from '@shopify/flash-list';
import type { TFunction } from 'i18next';
import { router, useIsFocused } from 'expo-router';
import Archive from 'lucide-react-native/icons/archive';
import Pencil from 'lucide-react-native/icons/pencil';
import Search from 'lucide-react-native/icons/search';
import Settings from 'lucide-react-native/icons/settings';
import SquarePen from 'lucide-react-native/icons/square-pen';
import X from 'lucide-react-native/icons/x';
import { useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { useStoreWithEqualityFn } from 'zustand/traditional';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Dot } from '@/chat/Rows';
import { activeLocale } from '@/i18n';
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
import { useContextLabel } from './context-label';
import { HostIcon } from './HostIcon';
import { useDrawer } from './DrawerShell';

type Bucket = 'today' | 'yesterday' | 'last7' | 'last30' | { month: number; year: number; withYear: boolean };

type Item =
  | { type: 'header'; key: string; bucket: Bucket }
  | { type: 'conv'; key: string; conv: Conversation; snippet?: string };

const EMPTY_MATCHES: Record<string, string> = {};

/** Compare only visible metadata and ignore items to avoid drawer renders while streaming. */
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
  const { t } = useTranslation();
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const drawer = useDrawer();
  // Timeline chunks replace conversation objects. Rerender the list only for metadata changes.
  const conversations = useStoreWithEqualityFn(useApp, (s) => s.conversations, sameConversationDirectory);
  const hostId = useApp((s) => s.hostId);
  const wsId = useApp((s) => s.workspaceByHost[s.hostId]);
  const activeId = useApp((s) => s.activeId);
  const open = useApp((s) => s.open);
  const { host, label } = useContextLabel();
  const [query, setQuery] = useState('');
  const [contentSearch, setContentSearch] = useState<{ scope: string; matches: Record<string, string> }>({
    scope: '',
    matches: EMPTY_MATCHES,
  });
  const [menuFor, setMenuFor] = useState<Conversation | null>(null);

  const trimmedQuery = query.trim();
  const searchScope = `${hostId}:${wsId ?? ''}:${trimmedQuery.toLowerCase()}`;

  useEffect(() => {
    if (!trimmedQuery || !hostId || !wsId) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      void paseoDataRuntime.searchCachedConversations(hostId, wsId, trimmedQuery).then((matches) => {
        if (!cancelled) setContentSearch({ scope: searchScope, matches });
      });
    }, 90);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [trimmedQuery, hostId, wsId, searchScope]);

  const contentMatches = trimmedQuery && contentSearch.scope === searchScope ? contentSearch.matches : EMPTY_MATCHES;

  const data = useMemo<Item[]>(() => {
    const q = trimmedQuery.toLowerCase();
    const list = Object.values(conversations)
      .filter((cv) => cv.hostId === hostId && cv.workspaceId === wsId)
      .filter((cv) => !q || cv.title.toLowerCase().includes(q) || !!contentMatches[cv.id])
      .sort((a, b) => b.updatedAt - a.updatedAt);
    const out: Item[] = [];
    let last = '';
    for (const cv of list) {
      const grouping = bucket(cv.updatedAt);
      const groupKey = bucketKey(grouping);
      if (groupKey !== last) {
        out.push({ type: 'header', key: `h-${groupKey}`, bucket: grouping });
        last = groupKey;
      }
      const titleHit = q ? cv.title.toLowerCase().includes(q) : true;
      out.push({ type: 'conv', key: cv.id, conv: cv, snippet: !titleHit ? contentMatches[cv.id] : undefined });
    }
    return out;
  }, [conversations, hostId, wsId, trimmedQuery, contentMatches]);

  const go = (id: string | null) => {
    open(id);
    drawer.close();
  };

  return (
    <View style={[styles.root, { paddingTop: insets.top + 6, paddingBottom: insets.bottom }]}>
      {/* Current host and workspace */}
      <Tap highlight scale={0.985} onPress={withKeyboardDismiss(() => router.push('/context'))} style={styles.ctx}>
        {host ? <HostIcon host={host} size={18} ring={c.bg} /> : null}
        <Text numberOfLines={1} style={[type.bodySmall, { color: c.text, fontWeight: '600', flex: 1 }]}>
          {label}
        </Text>
      </Tap>

      {/* Search */}
      <View style={[styles.search, { backgroundColor: c.elevated }]}>
        <Search size={17} color={c.textTertiary} />
        <TextInput
          value={query}
          onChangeText={setQuery}
          placeholder={t('drawer.search')}
          placeholderTextColor={c.textTertiary}
          style={[type.bodySmall, styles.searchInput, { color: c.text }]}
          cursorColor={c.accent}
          selectionColor={c.selection}
          selectionHandleColor={c.accent}
          returnKeyType="search"
        />
        {query ? (
          <Tap onPress={() => setQuery('')} hitSlop={10} accessibilityLabel={t('drawer.clearSearch')}>
            <X size={16} color={c.textTertiary} />
          </Tap>
        ) : null}
      </View>

      <Tap highlight scale={0.98} onPress={() => go(null)} style={styles.newChat}>
        <SquarePen size={19} color={c.text} strokeWidth={1.9} />
        <Text style={[type.body, { color: c.text, fontWeight: '600' }]}>{t('chat.newChat')}</Text>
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
              {!host ? t('drawer.emptyNoHost') : query ? t('drawer.emptyNoMatch') : t('drawer.emptyWorkspace')}
            </Text>
          }
          renderItem={({ item }) =>
            item.type === 'header' ? (
              <Text style={[type.caption, styles.section, { color: c.textTertiary }]}>{bucketLabel(item.bucket, t)}</Text>
            ) : (
              <ConvRow
                conv={item.conv}
                snippet={item.snippet}
                active={item.conv.id === activeId}
                drawerOpen={drawer.isOpen}
                onPress={() => go(item.conv.id)}
                onLongPress={() => {
                  dismissKeyboard();
                  haptic.longPress();
                  setMenuFor(item.conv);
                }}
              />
            )
          }
        />
      </View>

      <View style={[styles.footer, { borderTopColor: c.border }]}>
        <Tap highlight scale={0.98} onPress={withKeyboardDismiss(() => router.push('/settings'))} style={styles.footerBtn}>
          <Settings size={19} color={c.textSecondary} strokeWidth={1.9} />
          <Text style={[type.bodySmall, { color: c.textSecondary }]}>{t('drawer.settings')}</Text>
        </Tap>
      </View>

      <ConvMenu conv={menuFor} onClose={() => setMenuFor(null)} />
    </View>
  );
}

/**
 * Only running indicators depend on home focus. Keep useIsFocused here
 * so settings transitions skip expensive drawer and list rerenders on the first frame.
 */
function RunningDot({ color, drawerOpen }: { color: string; drawerOpen: boolean }) {
  const focused = useIsFocused();
  return <Dot color={color} active={drawerOpen && focused} />;
}

function ConvRow({
  conv,
  snippet,
  active,
  drawerOpen,
  onPress,
  onLongPress,
}: {
  conv: Conversation;
  snippet?: string;
  active: boolean;
  drawerOpen: boolean;
  onPress: () => void;
  onLongPress: () => void;
}) {
  const { t } = useTranslation();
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
      <View style={styles.rowBody}>
        <Text numberOfLines={1} style={[type.body, { color: c.text, fontWeight: active ? '600' : '400' }]}>
          {conv.title || t('chat.untitled')}
        </Text>
        {snippet ? (
          <Text numberOfLines={1} style={[type.micro, { color: c.textTertiary }]}>
            {snippet}
          </Text>
        ) : null}
      </View>
      {conv.status === 'running' ? <RunningDot color={c.accent} drawerOpen={drawerOpen} /> : null}
      {conv.status === 'permission' ? (
        <View style={[styles.badge, { backgroundColor: c.warnSoft }]}>
          <Text style={[type.micro, { color: c.warn, fontWeight: '600' }]}>{t('drawer.pendingPermission')}</Text>
        </View>
      ) : null}
    </Tap>
  );
}

const ARCHIVE_COMMIT_DELAY_MS = 4_200;

function ConvMenu({ conv: target, onClose }: { conv: Conversation | null; onClose: () => void }) {
  const { t } = useTranslation();
  const { c } = useTheme();
  const pendingArchive = useRef<UndoableAction | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  // Preserve the title and content throughout dismissal to avoid visible jumps.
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
      haptic.confirm();
      close();
    } catch {
      toast(t('drawer.renameFailed'));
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
          haptic.confirm();
        } catch {
          toast(t('drawer.archiveFailed'));
        }
      },
      onUndo: (value) => {
        if (pendingArchive.current === action) pendingArchive.current = null;
        paseoDataRuntime.restoreArchivedConversation(value);
      },
    });
    pendingArchive.current = action;
    toast(t('drawer.archivedUndo'), { label: t('common.undo'), run: () => { action.undo(); } });
  };

  return (
    <Sheet visible={!!target} onClose={close} title={editing !== null ? t('common.rename') : conv?.title || t('chat.untitled')}>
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
            disabled={!editing.trim() || saving}
            onPress={() => void saveRename()}
            style={[styles.saveBtn, { backgroundColor: c.ink, opacity: editing.trim() && !saving ? 1 : 0.35 }]}
          >
            {saving
              ? <Text style={[type.body, { color: c.onInk }]}>{t('common.saving')}</Text>
              : <Text style={[type.body, { color: c.onInk, fontWeight: '600' }]}>{t('common.save')}</Text>}
          </Tap>
        </View>
      ) : (
        <>
          <SheetRow icon={Pencil} label={t('common.rename')} onPress={() => setEditing(conv?.title ?? '')} />
          <SheetRow
            icon={Archive}
            label={t('common.archive')}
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

/** Group structured data and localize labels at render time. */
function bucket(ts: number): Bucket {
  const d = new Date(ts);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  // Round because daylight saving changes can shift day boundaries away from 24 hours.
  const diff = Math.round((today.getTime() - new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()) / 86_400_000);
  if (diff <= 0) return 'today';
  if (diff === 1) return 'yesterday';
  if (diff < 7) return 'last7';
  if (diff < 30) return 'last30';
  return { month: d.getMonth(), year: d.getFullYear(), withYear: d.getFullYear() !== today.getFullYear() };
}

function bucketKey(grouping: Bucket): string {
  return typeof grouping === 'string' ? grouping : `m-${grouping.year}-${grouping.month}`;
}

const BUCKET_KEYS = {
  today: 'drawer.bucketToday',
  yesterday: 'drawer.bucketYesterday',
  last7: 'drawer.bucketLast7',
  last30: 'drawer.bucketLast30',
} as const;

function bucketLabel(grouping: Bucket, t: TFunction): string {
  if (typeof grouping === 'string') return t(BUCKET_KEYS[grouping]);
  const date = new Date(grouping.year, grouping.month, 1);
  return new Intl.DateTimeFormat(
    activeLocale(),
    grouping.withYear ? { year: 'numeric', month: 'long' } : { month: 'long' },
  ).format(date);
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
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 44, paddingVertical: 8, paddingHorizontal: 10, borderRadius: radius.md },
  rowBody: { flex: 1, gap: 2 },
  badge: { paddingHorizontal: 7, paddingVertical: 2, borderRadius: radius.pill },
  footer: { borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 6, paddingBottom: 6 },
  footerBtn: { flexDirection: 'row', alignItems: 'center', gap: 12, height: 44, paddingHorizontal: 10, borderRadius: radius.md },
  renameInput: { borderRadius: radius.md, paddingHorizontal: 14, height: 50 },
  saveBtn: { height: 48, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center' },
});
