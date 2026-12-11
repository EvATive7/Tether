import { FlashList, type FlashListRef } from '@shopify/flash-list';
import { ArrowDown } from 'lucide-react-native';
import { forwardRef, memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { type LayoutChangeEvent, type ScrollViewProps, StyleSheet, View } from 'react-native';
import {
  KeyboardChatScrollView,
  type KeyboardChatScrollViewRef,
  KeyboardStickyView,
} from 'react-native-keyboard-controller';
import Animated, { useAnimatedStyle, useSharedValue, withTiming, type SharedValue } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { paseoDataRuntime } from '@/paseo/data-runtime';
import { useApp } from '@/store/app';
import { useTheme } from '@/theme';
import { Tap } from '@/ui/Tap';
import { toast } from '@/ui/Toast';
import { type Row, buildRows } from './timeline';
import { Appear, EndRow, PermissionRow, TextRow, ThinkingRow, ToolsRow, UserRow, WorkingRow } from './Rows';

const PAD_TOP = 8;
const PAD_BOTTOM = 20;

type ScrollProps = ScrollViewProps & {
  blankSpace: SharedValue<number>;
  chatRef: { current: KeyboardChatScrollViewRef | null };
  offset: number;
  onEndVisible: (v: boolean) => void;
};

// eslint-disable-next-line react/display-name
const ChatScrollView = forwardRef<KeyboardChatScrollViewRef, ScrollProps>(
  ({ blankSpace, chatRef, offset, onEndVisible, ...props }, ref) => {
    const setRef = useCallback(
      (inst: KeyboardChatScrollViewRef | null) => {
        if (typeof ref === 'function') ref(inst);
        else if (ref) ref.current = inst;
        chatRef.current = inst;
      },
      [ref, chatRef],
    );
    return (
      <KeyboardChatScrollView
        ref={setRef}
        automaticallyAdjustContentInsets={false}
        contentInsetAdjustmentBehavior="never"
        keyboardDismissMode="interactive"
        keyboardShouldPersistTaps="handled"
        keyboardLiftBehavior="persistent"
        blankSpace={blankSpace}
        offset={offset}
        onEndVisible={onEndVisible}
        {...props}
      />
    );
  },
);

type Props = {
  conversationId: string;
  /** 刚在本页创建的对话：第一条消息也算新出现的（淡入、顶到上方） */
  isNew?: boolean;
  onScrolled: (scrolled: boolean) => void;
};

export function ChatList({ conversationId, isNew, onScrolled }: Props) {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const items = useApp((s) => s.conversations[conversationId]?.items);
  const status = useApp((s) => s.conversations[conversationId]?.status ?? 'idle');

  const rows = useMemo(() => buildRows(items ?? [], status), [items, status]);

  const [mountedAt] = useState(() => (isNew ? 0 : Date.now()));
  const listRef = useRef<FlashListRef<Row>>(null);
  const chatRef = useRef<KeyboardChatScrollViewRef | null>(null);

  // ── 发送后把用户消息顶到视口上方：用 blankSpace 在下方留白，回复在留白里展开 ──
  // 只在本页发出消息后才留白；打开历史对话时按正常内容高度显示，不在底部留一大片空。
  const blankSpace = useSharedValue(0);
  const viewport = useRef(0);
  const heights = useRef(new Map<string, number>());
  // 行被移除（例如切换会话、tail 重建）后清掉对应高度记录，别让 Map 无限增长。
  useEffect(() => {
    const map = heights.current;
    if (map.size <= rows.length + 32) return;
    const live = new Set(rows.map((row) => row.key));
    for (const key of [...map.keys()]) if (!live.has(key)) map.delete(key);
  }, [rows]);
  const scrolledFor = useRef<string | null>(null);
  const lastUserIdx = useMemo(() => {
    for (let i = rows.length - 1; i >= 0; i--) if (rows[i].type === 'user') return i;
    return -1;
  }, [rows]);
  const lastUser = lastUserIdx >= 0 ? rows[lastUserIdx] : null;
  const freshUserKey = lastUser?.type === 'user' && lastUser.item.createdAt > mountedAt ? lastUser.key : null;

  // 布局回调要保持引用稳定（否则流式输出时每次都会让所有行重绘），所以经 ref 读最新的行数据
  const latest = useRef({ rows, lastUserIdx, freshUserKey });
  useLayoutEffect(() => {
    latest.current = { rows, lastUserIdx, freshUserKey };
  });

  const recomputeBlank = useCallback(() => {
    const { rows: rs, lastUserIdx: from, freshUserKey: fresh } = latest.current;
    if (!fresh || !viewport.current) {
      blankSpace.set(0);
      return;
    }
    let tail = 0;
    for (let i = from; i < rs.length; i++) tail += heights.current.get(rs[i].key) ?? 0;
    blankSpace.set(Math.max(0, viewport.current - tail - PAD_TOP - PAD_BOTTOM));
  }, [blankSpace]);

  useEffect(recomputeBlank, [recomputeBlank, rows, freshUserKey]);

  // 新发出的用户消息：等它完成布局、留白算好后滚到底（此时它正好在顶部）。
  // 在布局回调里直接判断，不依赖 effect 的先后顺序。
  const onRowLayout = useCallback(
    (key: string, h: number) => {
      if (heights.current.get(key) === h) return;
      heights.current.set(key, h);
      recomputeBlank();
      if (key === latest.current.freshUserKey && scrolledFor.current !== key) {
        scrolledFor.current = key;
        requestAnimationFrame(() => chatRef.current?.scrollToEnd({ animated: true }));
      }
    },
    [recomputeBlank],
  );

  // ── 回到底部按钮 ──
  const [atEnd, setAtEnd] = useState(true);
  const btn = useSharedValue(0);
  useEffect(() => {
    btn.set(withTiming(atEnd ? 0 : 1, { duration: 180 }));
  }, [atEnd, btn]);
  const btnStyle = useAnimatedStyle(() => ({
    opacity: btn.get(),
    transform: [{ scale: 0.85 + btn.get() * 0.15 }],
  }));

  const renderScroll = useCallback(
    (props: ScrollViewProps) => (
      <ChatScrollView
        {...props}
        blankSpace={blankSpace}
        chatRef={chatRef}
        offset={insets.bottom}
        onEndVisible={setAtEnd}
      />
    ),
    [blankSpace, insets.bottom],
  );

  const scrolled = useRef(false);
  const renderItem = useCallback(
    ({ item }: { item: Row }) => (
      <RowView row={item} conversationId={conversationId} mountedAt={mountedAt} onLayout={onRowLayout} />
    ),
    [conversationId, mountedAt, onRowLayout],
  );

  return (
    <View
      style={styles.root}
      onLayout={(e: LayoutChangeEvent) => {
        viewport.current = e.nativeEvent.layout.height;
        recomputeBlank();
      }}
    >
      <FlashList
        ref={listRef}
        data={rows}
        keyExtractor={(r) => r.key}
        getItemType={(r) => r.type}
        renderItem={renderItem}
        renderScrollComponent={renderScroll}
        contentContainerStyle={{ paddingHorizontal: 20, paddingTop: PAD_TOP, paddingBottom: PAD_BOTTOM }}
        maintainVisibleContentPosition={{
          startRenderingFromBottom: !freshUserKey,
          autoscrollToBottomThreshold: -1,
        }}
        initialScrollIndex={rows.length > 0 ? rows.length - 1 : undefined}
        onStartReached={() => {
          void paseoDataRuntime.loadOlder(conversationId).catch(() => toast('加载历史失败，请重试'));
        }}
        onStartReachedThreshold={0.15}
        showsVerticalScrollIndicator={false}
        onScroll={(e) => {
          const s = e.nativeEvent.contentOffset.y > 4;
          if (s !== scrolled.current) {
            scrolled.current = s;
            onScrolled(s);
          }
        }}
        scrollEventThrottle={32}
      />
      {/* 跟输入框一起随键盘上移，键盘打开时也不会被挡住 */}
      <KeyboardStickyView offset={{ closed: 0, opened: insets.bottom }} style={styles.toBottom} pointerEvents="box-none">
        <Animated.View style={btnStyle} pointerEvents={atEnd ? 'none' : 'auto'}>
          <Tap
            haptics="tap"
            onPress={() => chatRef.current?.scrollToEnd({ animated: true })}
            style={[styles.toBottomBtn, { backgroundColor: c.surface, borderColor: c.border }]}
            accessibilityLabel="回到底部"
          >
            <ArrowDown size={18} color={c.text} />
          </Tap>
        </Animated.View>
      </KeyboardStickyView>
    </View>
  );
}

/** 行对象由 timeline.ts 按条目缓存，没变就是同一个对象，memo 后不会重绘。 */
const RowView = memo(function RowView({
  row,
  conversationId,
  mountedAt,
  onLayout,
}: {
  row: Row;
  conversationId: string;
  mountedAt: number;
  onLayout: (key: string, h: number) => void;
}) {
  const fresh =
    row.type === 'working' || (row.type === 'tools' ? row.items[0].createdAt : row.item.createdAt) > mountedAt;
  return (
    <View onLayout={(e) => onLayout(row.key, e.nativeEvent.layout.height)}>
      <Appear fresh={fresh}>{renderRow(row, conversationId)}</Appear>
    </View>
  );
});

function renderRow(row: Row, conversationId: string) {
  switch (row.type) {
    case 'user':
      return <UserRow item={row.item} />;
    case 'thinking':
      return <ThinkingRow item={row.item} />;
    case 'tools':
      return <ToolsRow items={row.items} />;
    case 'text':
      return <TextRow text={row.item.text} />;
    case 'permission':
      return <PermissionRow item={row.item} conversationId={conversationId} />;
    case 'end':
      return <EndRow item={row.item} copyText={row.copyText} />;
    case 'working':
      return <WorkingRow />;
  }
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  toBottom: { position: 'absolute', alignSelf: 'center', bottom: 14 },
  toBottomBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 3,
  },
});
