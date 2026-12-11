import { FlashList, type FlashListRef } from '@shopify/flash-list';
import { ArrowDown } from 'lucide-react-native';
import { forwardRef, memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { type LayoutChangeEvent, type ScrollViewProps, StyleSheet, View } from 'react-native';
import {
  KeyboardChatScrollView,
  type KeyboardChatScrollViewRef,
  KeyboardStickyView,
  useGenericKeyboardHandler,
} from 'react-native-keyboard-controller';
import Animated, {
  Easing,
  runOnJS,
  useAnimatedReaction,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { paseoDataRuntime } from '@/paseo/data-runtime';
import { useApp } from '@/store/app';
import { useTheme } from '@/theme';
import type { ConversationStatus, TimelineItem } from '@/types';
import { Tap } from '@/ui/Tap';
import { toast } from '@/ui/Toast';
import { Appear, EndRow, PermissionRow, TextRow, ThinkingRow, ToolsRow, UserRow, WorkingRow } from './Rows';
import { type Row, buildRows } from './timeline';

const PAD_TOP = 8;
const PAD_BOTTOM = 20;
const STREAM_THROTTLE_MS = 48;
const BOTTOM_BTN_SHOW_DIST = 110;
const BOTTOM_BTN_HIDE_DIST = 32;
const EMPTY_ITEMS: TimelineItem[] = [];

type ScrollProps = ScrollViewProps & {
  blankSpace: SharedValue<number>;
  chatRef: { current: KeyboardChatScrollViewRef | null };
  offset: number;
  onInsetBottomChange: (bottom: number) => void;
};

// eslint-disable-next-line react/display-name
const ChatScrollView = forwardRef<KeyboardChatScrollViewRef, ScrollProps>(
  ({ blankSpace, chatRef, offset, onInsetBottomChange, ...props }, ref) => {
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
        onContentInsetChange={(insets) => onInsetBottomChange(insets.bottom)}
        {...props}
      />
    );
  },
);

/**
 * 直接订阅 store 并节流纯流式文字追加（约 20fps），避免每吐几个 token 就触发 ChatList 重渲染、
 * 重跑 marked.lexer 和列表布局；结构变化（新消息、工具调用、turn 结束、切换对话、加载历史）则立即同步刷新。
 */
function useThrottledConversation(conversationId: string): { items: TimelineItem[]; status: ConversationStatus } {
  const [state, setState] = useState<{ items: TimelineItem[]; status: ConversationStatus }>(() => {
    const conv = useApp.getState().conversations[conversationId];
    return { items: conv?.items ?? EMPTY_ITEMS, status: conv?.status ?? 'idle' };
  });
  const [prevId, setPrevId] = useState(conversationId);
  if (conversationId !== prevId) {
    setPrevId(conversationId);
    const conv = useApp.getState().conversations[conversationId];
    setState({ items: conv?.items ?? EMPTY_ITEMS, status: conv?.status ?? 'idle' });
  }

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    let lastCommitAt = 0;
    const read = () => {
      const conv = useApp.getState().conversations[conversationId];
      return { items: conv?.items ?? EMPTY_ITEMS, status: conv?.status ?? ('idle' as ConversationStatus) };
    };
    let committed = read();
    const unsub = useApp.subscribe((appState) => {
      const conv = appState.conversations[conversationId];
      const nextItems = conv?.items ?? EMPTY_ITEMS;
      const nextStatus = conv?.status ?? 'idle';
      if (nextItems === committed.items && nextStatus === committed.status) return;

      const isTailTextAppend =
        committed.status === nextStatus &&
        nextItems.length > 0 &&
        nextItems.length === committed.items.length &&
        nextItems[nextItems.length - 1]?.id === committed.items[committed.items.length - 1]?.id &&
        isLiveTextItem(nextItems[nextItems.length - 1]) &&
        nextItems.slice(0, -1).every((entry, idx) => entry === committed.items[idx]);

      if (!isTailTextAppend) {
        if (timer) {
          clearTimeout(timer);
          timer = null;
        }
        lastCommitAt = Date.now();
        committed = { items: nextItems, status: nextStatus };
        setState(committed);
        return;
      }

      const elapsed = Date.now() - lastCommitAt;
      if (elapsed >= STREAM_THROTTLE_MS) {
        if (timer) {
          clearTimeout(timer);
          timer = null;
        }
        lastCommitAt = Date.now();
        committed = { items: nextItems, status: nextStatus };
        setState(committed);
        return;
      }

      if (!timer) {
        timer = setTimeout(() => {
          timer = null;
          lastCommitAt = Date.now();
          committed = read();
          setState(committed);
        }, STREAM_THROTTLE_MS - elapsed);
      }
    });
    return () => {
      unsub();
      if (timer) clearTimeout(timer);
    };
  }, [conversationId]);

  return state;
}

function isLiveTextItem(item: TimelineItem | undefined): boolean {
  if (!item) return false;
  if (item.kind === 'assistant') return !!item.streaming;
  if (item.kind === 'thinking') return !item.done;
  return false;
}

type Props = {
  conversationId: string;
  /** 刚在本页创建的对话：第一条消息也算新出现的（淡入、顶到上方） */
  isNew?: boolean;
  onScrolled: (scrolled: boolean) => void;
};

export function ChatList({ conversationId, isNew, onScrolled }: Props) {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const throttled = useThrottledConversation(conversationId);

  const rows = useMemo(() => buildRows(throttled.items, throttled.status), [throttled.items, throttled.status]);

  const [mountedAt] = useState(() => (isNew ? 0 : Date.now()));
  const listRef = useRef<FlashListRef<Row>>(null);
  const chatRef = useRef<KeyboardChatScrollViewRef | null>(null);

  // 打开已有长对话时先在后台帧定位到真正的最底端，避免从顶跳到底的视觉闪烁
  const [initialReady, setInitialReady] = useState(() => !!isNew);
  const initialDoneRef = useRef(!!isNew);
  const userTouchedRef = useRef(false);

  // ── 滚动与几何状态（UI 线程驱动回到底部按钮，零不必要重渲染） ──
  const blankSpace = useSharedValue(0);
  const scrollYSV = useSharedValue(0);
  const viewportHSV = useSharedValue(0);
  const contentHSV = useSharedValue(0);
  const keyboardInsetSV = useSharedValue(0);
  const readySV = useSharedValue(isNew ? 1 : 0);

  const viewportRef = useRef(0);
  const contentHRef = useRef(0);
  const scrollYRef = useRef(0);
  const insetBottomRef = useRef(0);
  const keyboardInsetRef = useRef(0);
  const desiredBlankRef = useRef(0);

  useGenericKeyboardHandler(
    {
      onMove: (e) => {
        'worklet';
        keyboardInsetSV.set(Math.max(0, e.height - insets.bottom));
      },
      onEnd: (e) => {
        'worklet';
        keyboardInsetSV.set(Math.max(0, e.height - insets.bottom));
        keyboardInsetRef.current = Math.max(0, e.height - insets.bottom);
      },
    },
    [insets.bottom],
  );

  // ── 发送后把用户消息顶到视口上方：用 blankSpace 在下方留白，回复在留白里展开 ──
  const heights = useRef(new Map<string, number>());
  useEffect(() => {
    const map = heights.current;
    if (map.size <= rows.length + 32) return;
    const live = new Set(rows.map((row) => row.key));
    for (const key of [...map.keys()]) if (!live.has(key)) map.delete(key);
  }, [rows]);

  const scrolledFor = useRef<string | null>(null);
  const pendingTurnScroll = useRef<string | null>(null);

  const lastUserIdx = useMemo(() => {
    for (let i = rows.length - 1; i >= 0; i--) if (rows[i].type === 'user') return i;
    return -1;
  }, [rows]);
  const lastUser = lastUserIdx >= 0 ? rows[lastUserIdx] : null;
  const freshUserKey = lastUser?.type === 'user' && lastUser.item.createdAt > mountedAt ? lastUser.key : null;

  const latest = useRef({ rows, lastUserIdx, freshUserKey });
  useLayoutEffect(() => {
    latest.current = { rows, lastUserIdx, freshUserKey };
  });

  const scrollToY = useCallback((y: number, animated: boolean) => {
    const target = Math.max(0, y);
    chatRef.current?.scrollTo({ y: target, animated });
  }, []);

  const executeTurnScroll = useCallback(
    (key: string) => {
      if (scrolledFor.current === key) return;
      scrolledFor.current = key;
      pendingTurnScroll.current = null;
      const effectiveBottom = Math.max(desiredBlankRef.current, insetBottomRef.current);
      const target = Math.max(0, contentHRef.current - viewportRef.current + effectiveBottom);
      scrollToY(target, true);
    },
    [scrollToY],
  );

  const recomputeBlank = useCallback(() => {
    const { rows: rs, lastUserIdx: from, freshUserKey: fresh } = latest.current;
    if (!fresh || !viewportRef.current) {
      desiredBlankRef.current = 0;
      blankSpace.set(0);
      return;
    }
    let tail = 0;
    for (let i = from; i < rs.length; i++) tail += heights.current.get(rs[i].key) ?? 0;
    const nextBlank = Math.max(0, viewportRef.current - tail - PAD_TOP - PAD_BOTTOM);
    desiredBlankRef.current = nextBlank;
    blankSpace.set(nextBlank);
  }, [blankSpace]);

  useEffect(recomputeBlank, [recomputeBlank, rows, freshUserKey]);

  const settleInitialPosition = useCallback(() => {
    if (initialDoneRef.current || userTouchedRef.current) return;
    if (!viewportRef.current) return;
    if (latest.current.rows.length === 0) return;

    if (contentHRef.current <= 0) return;

    if (contentHRef.current <= viewportRef.current + 2) {
      // 短对话从顶部自然排起（Claude App 做法）
      initialDoneRef.current = true;
      readySV.set(1);
      setInitialReady(true);
      return;
    }

    // 长对话先让 FlashList 定位到尾部再对齐到真实底端
    initialDoneRef.current = true;
    listRef.current?.scrollToEnd({ animated: false });
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        if (!userTouchedRef.current) {
          const target = Math.max(0, contentHRef.current - viewportRef.current + insetBottomRef.current);
          scrollToY(target, false);
        }
        readySV.set(1);
        setInitialReady(true);
      });
    });
  }, [readySV, scrollToY]);

  // 首屏兜底：如果对话是空的或加载很快，最多 120ms 内必定显现
  useEffect(() => {
    if (initialReady) return;
    const timer = setTimeout(() => {
      settleInitialPosition();
      if (!initialDoneRef.current) {
        initialDoneRef.current = true;
        readySV.set(1);
        setInitialReady(true);
      }
    }, 120);
    return () => clearTimeout(timer);
  }, [initialReady, readySV, settleInitialPosition]);

  // 刚打开会话后如果从远端补来了更新内容，且用户没手动翻走，顺滑跟到最新底端
  const prevRowCount = useRef(rows.length);
  useEffect(() => {
    const prev = prevRowCount.current;
    prevRowCount.current = rows.length;
    if (!initialDoneRef.current) {
      settleInitialPosition();
      return;
    }
    if (
      rows.length > prev &&
      !freshUserKey &&
      !userTouchedRef.current &&
      contentHRef.current > viewportRef.current
    ) {
      requestAnimationFrame(() => {
        const target = Math.max(0, contentHRef.current - viewportRef.current + insetBottomRef.current);
        scrollToY(target, false);
      });
    }
  }, [rows.length, freshUserKey, settleInitialPosition, scrollToY]);

  const onRowLayout = useCallback(
    (key: string, h: number) => {
      if (heights.current.get(key) === h) return;
      heights.current.set(key, h);
      recomputeBlank();
      if (key === latest.current.freshUserKey && scrolledFor.current !== key) {
        pendingTurnScroll.current = key;
        requestAnimationFrame(() => {
          // 若所需留白已就位（例如为 0 或已被键盘/现有 inset 覆盖），直接滚动；否则等 onInsetBottomChange 到位再滚
          if (
            pendingTurnScroll.current === key &&
            insetBottomRef.current >= desiredBlankRef.current - 2
          ) {
            executeTurnScroll(key);
          } else {
            // 兜底：若 native inset 回调未触发（数值恰好相同），下一帧补滚一次
            setTimeout(() => {
              if (pendingTurnScroll.current === key) executeTurnScroll(key);
            }, 40);
          }
        });
      }
    },
    [recomputeBlank, executeTurnScroll],
  );

  const onInsetBottomChange = useCallback(
    (bottom: number) => {
      insetBottomRef.current = bottom;
      const pending = pendingTurnScroll.current;
      if (pending && scrolledFor.current !== pending && bottom >= desiredBlankRef.current - 2) {
        requestAnimationFrame(() => executeTurnScroll(pending));
      }
    },
    [executeTurnScroll],
  );

  // ── 回到底部按钮：纯 UI 线程计算距离与动画，带滞回防抖 ──
  const btnVisibleSV = useSharedValue(0);
  const btnProgress = useSharedValue(0);
  const [btnInteractive, setBtnInteractive] = useState(false);

  useAnimatedReaction(
    () => {
      if (readySV.get() === 0 || viewportHSV.get() <= 0 || contentHSV.get() <= viewportHSV.get()) {
        return 0;
      }
      const dist = contentHSV.get() + keyboardInsetSV.get() - (scrollYSV.get() + viewportHSV.get());
      const cur = btnVisibleSV.get();
      if (cur === 0 && dist > BOTTOM_BTN_SHOW_DIST) return 1;
      if (cur === 1 && dist < BOTTOM_BTN_HIDE_DIST) return 0;
      return cur;
    },
    (next, prev) => {
      if (next !== prev) {
        btnVisibleSV.set(next);
        btnProgress.set(withTiming(next, { duration: 170, easing: Easing.out(Easing.cubic) }));
        runOnJS(setBtnInteractive)(next === 1);
      }
    },
  );

  const btnStyle = useAnimatedStyle(() => {
    const p = btnProgress.get();
    return {
      opacity: p,
      transform: [{ translateY: (1 - p) * 12 }, { scale: 0.92 + p * 0.08 }],
    };
  });

  const handleToBottom = useCallback(() => {
    const target = Math.max(0, contentHRef.current - viewportRef.current + keyboardInsetRef.current);
    if (scrollYRef.current + viewportRef.current < contentHRef.current - viewportRef.current * 1.5) {
      listRef.current?.scrollToEnd({ animated: true });
      setTimeout(() => {
        const updated = Math.max(0, contentHRef.current - viewportRef.current + keyboardInsetRef.current);
        scrollToY(updated, true);
      }, 60);
    } else {
      scrollToY(target, true);
    }
  }, [scrollToY]);

  const renderScroll = useCallback(
    (props: ScrollViewProps) => (
      <ChatScrollView
        {...props}
        blankSpace={blankSpace}
        chatRef={chatRef}
        offset={insets.bottom}
        onInsetBottomChange={onInsetBottomChange}
      />
    ),
    [blankSpace, insets.bottom, onInsetBottomChange],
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
      style={[styles.root, !initialReady && styles.hidden]}
      onLayout={(e: LayoutChangeEvent) => {
        const h = e.nativeEvent.layout.height;
        viewportRef.current = h;
        viewportHSV.set(h);
        recomputeBlank();
        settleInitialPosition();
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
          autoscrollToBottomThreshold: -1,
        }}
        onContentSizeChange={(_, h) => {
          contentHRef.current = h;
          contentHSV.set(h);
          settleInitialPosition();
        }}
        onCommitLayoutEffect={() => {
          settleInitialPosition();
        }}
        onScrollBeginDrag={() => {
          userTouchedRef.current = true;
        }}
        onStartReached={() => {
          void paseoDataRuntime.loadOlder(conversationId).catch(() => toast('加载历史失败，请重试'));
        }}
        onStartReachedThreshold={0.15}
        showsVerticalScrollIndicator={false}
        onScroll={(e) => {
          const y = e.nativeEvent.contentOffset.y;
          scrollYRef.current = y;
          scrollYSV.set(y);
          const ch = e.nativeEvent.contentSize.height;
          if (ch > 0 && ch !== contentHRef.current) {
            contentHRef.current = ch;
            contentHSV.set(ch);
          }
          const s = y > 4;
          if (s !== scrolled.current) {
            scrolled.current = s;
            onScrolled(s);
          }
        }}
        scrollEventThrottle={16}
      />
      {/* 跟输入框一起随键盘上移，键盘打开时也不会被挡住 */}
      <KeyboardStickyView offset={{ closed: 0, opened: insets.bottom }} style={styles.toBottom} pointerEvents="box-none">
        <Animated.View style={btnStyle} pointerEvents={btnInteractive ? 'auto' : 'none'}>
          <Tap
            haptics="tap"
            onPress={handleToBottom}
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
  hidden: { opacity: 0 },
  toBottom: { position: 'absolute', alignSelf: 'center', bottom: 16 },
  toBottomBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 3,
    shadowColor: '#000',
    shadowOpacity: 0.08,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 2 },
  },
});
