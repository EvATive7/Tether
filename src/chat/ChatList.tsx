import { FlashList, type FlashListRef } from '@shopify/flash-list';
import ArrowDown from 'lucide-react-native/icons/arrow-down';
import { forwardRef, memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { type LayoutChangeEvent, type ScrollViewProps, StyleSheet, Text, View } from 'react-native';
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
} from 'react-native-reanimated';
import { useTranslation } from 'react-i18next';
import RotateCw from 'lucide-react-native/icons/rotate-cw';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { paseoDataRuntime } from '@/paseo/data-runtime';
import { useApp } from '@/store/app';
import { type, useTheme } from '@/theme';
import { haptic } from '@/ui/haptics';
import type { ConversationStatus, TimelineItem } from '@/types';
import { Tap } from '@/ui/Tap';
import { toast } from '@/ui/Toast';
import { Appear, CompactionRow, EndRow, ErrorRow, PermissionRow, ProcessRow, TextRow, UserRow, WorkingRow } from './Rows';
import { QuestionRow, isQuestionPermission } from './QuestionCard';
import { type Row, buildRows } from './timeline';

const PAD_TOP = 8;
const PAD_BOTTOM = 20;
const STREAM_THROTTLE_MS = 48;
const BOTTOM_BTN_SHOW_DIST = 110;
const BOTTOM_BTN_HIDE_DIST = 32;
const AUTO_FOLLOW_BREAK_DIST = 60;
const AUTO_FOLLOW_RESUME_DIST = 28;
const EMPTY_ITEMS: TimelineItem[] = [];

type ScrollProps = ScrollViewProps & {
  chatRef: { current: KeyboardChatScrollViewRef | null };
  offset: number;
  onInsetBottomChange: (bottom: number) => void;
};

// eslint-disable-next-line react/display-name
const ChatScrollView = forwardRef<KeyboardChatScrollViewRef, ScrollProps>(
  ({ chatRef, offset, onInsetBottomChange, ...props }, ref) => {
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
  /** 刚在本页创建的对话：第一条消息也算新出现的（淡入） */
  isNew?: boolean;
  onScrolled: (scrolled: boolean) => void;
};

export function ChatList({ conversationId, isNew, onScrolled }: Props) {
  const { t } = useTranslation();
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const throttled = useThrottledConversation(conversationId);
  const timelineFailed = useApp((state) => state.timelineErrors[conversationId] === true);

  const rows = useMemo(() => buildRows(throttled.items, throttled.status), [throttled.items, throttled.status]);

  const [mountedAt] = useState(() => (isNew ? 0 : Date.now()));
  const listRef = useRef<FlashListRef<Row>>(null);
  const chatRef = useRef<KeyboardChatScrollViewRef | null>(null);

  // 打开已有长对话时先在后台帧定位到最底端，避免从顶跳到底的视觉闪烁
  const [initialReady, setInitialReady] = useState(() => !!isNew);
  const initialDoneRef = useRef(!!isNew);
  const userTouchedRef = useRef(false);
  // 处于底部附近或刚发送消息时自动跟随最新进展；用户主动上滑看历史时暂停
  const autoFollowRef = useRef(true);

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
  const rowCountRef = useRef(rows.length);
  useLayoutEffect(() => {
    rowCountRef.current = rows.length;
  });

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

  const scrollToY = useCallback((y: number, animated: boolean) => {
    chatRef.current?.scrollTo({ y: Math.max(0, y), animated });
  }, []);

  const scrollToBottom = useCallback(
    (animated: boolean) => {
      const bottomPad = Math.max(insetBottomRef.current, keyboardInsetRef.current);
      const target = Math.max(0, contentHRef.current - viewportRef.current + bottomPad);
      scrollToY(target, animated);
    },
    [scrollToY],
  );

  const settleInitialPosition = useCallback(() => {
    if (initialDoneRef.current || userTouchedRef.current) return;
    if (!viewportRef.current || rowCountRef.current === 0 || contentHRef.current <= 0) return;

    if (contentHRef.current <= viewportRef.current + 2) {
      // 短对话从顶部自然排起
      initialDoneRef.current = true;
      readySV.set(1);
      setInitialReady(true);
      return;
    }

    // 长对话先让 FlashList 定位到尾部，再对齐到真正的最底端
    initialDoneRef.current = true;
    listRef.current?.scrollToEnd({ animated: false });
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        if (!userTouchedRef.current) scrollToBottom(false);
        readySV.set(1);
        setInitialReady(true);
      });
    });
  }, [readySV, scrollToBottom]);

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

  // 发送新消息时恢复自动跟随并滚到底部
  const lastUserKey = (() => {
    for (let i = rows.length - 1; i >= 0; i--) {
      const row = rows[i];
      if (row.type === 'user' && row.item.createdAt > mountedAt) return row.key;
    }
    return null;
  })();
  const prevFreshUserRef = useRef<string | null>(lastUserKey);
  useEffect(() => {
    if (!lastUserKey || lastUserKey === prevFreshUserRef.current) return;
    prevFreshUserRef.current = lastUserKey;
    autoFollowRef.current = true;
    userTouchedRef.current = false;
    requestAnimationFrame(() => {
      if (contentHRef.current + keyboardInsetRef.current > viewportRef.current) {
        if (scrollYRef.current + viewportRef.current < contentHRef.current - viewportRef.current * 1.2) {
          listRef.current?.scrollToEnd({ animated: true });
          setTimeout(() => scrollToBottom(true), 60);
        } else {
          scrollToBottom(true);
        }
      }
    });
  }, [lastUserKey, scrollToBottom]);

  // ── 回到底部按钮：纯 UI 线程计算距离，直接渐隐/渐显（无缩放、无 elevation 多边形伪影） ──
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
        btnProgress.set(withTiming(next, { duration: 150, easing: Easing.out(Easing.quad) }));
        runOnJS(setBtnInteractive)(next === 1);
      }
    },
  );

  const btnStyle = useAnimatedStyle(() => ({
    opacity: btnProgress.get(),
  }));

  const handleToBottom = useCallback(() => {
    autoFollowRef.current = true;
    userTouchedRef.current = false;
    if (scrollYRef.current + viewportRef.current < contentHRef.current - viewportRef.current * 1.5) {
      listRef.current?.scrollToEnd({ animated: true });
      setTimeout(() => scrollToBottom(true), 60);
    } else {
      scrollToBottom(true);
    }
  }, [scrollToBottom]);

  const onInsetBottomChange = useCallback(
    (bottom: number) => {
      insetBottomRef.current = bottom;
      if (initialDoneRef.current && autoFollowRef.current && contentHRef.current + bottom > viewportRef.current) {
        requestAnimationFrame(() => scrollToBottom(false));
      }
    },
    [scrollToBottom],
  );

  const renderScroll = useCallback(
    (props: ScrollViewProps) => (
      <ChatScrollView
        {...props}
        chatRef={chatRef}
        offset={insets.bottom}
        onInsetBottomChange={onInsetBottomChange}
      />
    ),
    [insets.bottom, onInsetBottomChange],
  );

  const scrolled = useRef(false);
  const renderItem = useCallback(
    ({ item }: { item: Row }) => <RowView row={item} conversationId={conversationId} mountedAt={mountedAt} />,
    [conversationId, mountedAt],
  );

  return (
    <View
      style={[styles.root, !initialReady && styles.hidden]}
      onLayout={(e: LayoutChangeEvent) => {
        const h = e.nativeEvent.layout.height;
        viewportRef.current = h;
        viewportHSV.set(h);
        settleInitialPosition();
        if (initialDoneRef.current && autoFollowRef.current && contentHRef.current + keyboardInsetRef.current > h) {
          requestAnimationFrame(() => scrollToBottom(false));
        }
      }}
    >
      {timelineFailed ? (
        <Tap
          haptics="tap"
          onPress={() => {
            haptic.light();
            paseoDataRuntime.retryOpenTimeline(conversationId);
          }}
          style={[styles.timelineError, { backgroundColor: c.surface, borderColor: c.danger }]}
        >
          <RotateCw size={13} color={c.danger} />
          <Text style={[type.caption, { color: c.danger, flex: 1 }]}>{t('chat.timelineError')}</Text>
          <Text style={[type.caption, { color: c.danger, fontWeight: '600' }]}>{t('chat.timelineRetry')}</Text>
        </Tap>
      ) : null}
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
          const grew = h > contentHRef.current;
          contentHRef.current = h;
          contentHSV.set(h);
          if (!initialDoneRef.current) {
            settleInitialPosition();
            return;
          }
          if (grew && autoFollowRef.current && h + keyboardInsetRef.current > viewportRef.current) {
            requestAnimationFrame(() => {
              if (autoFollowRef.current) scrollToBottom(false);
            });
          }
        }}
        onCommitLayoutEffect={() => {
          settleInitialPosition();
        }}
        onScrollBeginDrag={() => {
          userTouchedRef.current = true;
        }}
        onStartReached={() => {
          void paseoDataRuntime.loadOlder(conversationId).catch(() => toast(t('chat.historyFailed')));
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
          if (userTouchedRef.current && contentHRef.current > viewportRef.current) {
            const dist = contentHRef.current + keyboardInsetRef.current - (y + viewportRef.current);
            if (dist > AUTO_FOLLOW_BREAK_DIST) autoFollowRef.current = false;
            else if (dist <= AUTO_FOLLOW_RESUME_DIST) autoFollowRef.current = true;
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
            style={[styles.toBottomBtn, { backgroundColor: c.surface, borderColor: c.borderStrong }]}
            accessibilityLabel={t('chat.backToBottom')}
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
}: {
  row: Row;
  conversationId: string;
  mountedAt: number;
}) {
  const fresh =
    row.type === 'working' || (row.type === 'process' ? row.items[0]!.createdAt : row.item.createdAt) > mountedAt;
  return <Appear fresh={fresh}>{renderRow(row, conversationId)}</Appear>;
});

function renderRow(row: Row, conversationId: string) {
  switch (row.type) {
    case 'user':
      return <UserRow item={row.item} conversationId={conversationId} />;
    case 'process':
      return <ProcessRow items={row.items} running={row.running} conversationId={conversationId} />;
    case 'text':
      return <TextRow text={row.item.text} streaming={row.item.streaming} streamKey={row.item.id} />;
    case 'permission':
      return isQuestionPermission(row.item)
        ? <QuestionRow item={row.item} conversationId={conversationId} />
        : <PermissionRow item={row.item} conversationId={conversationId} />;
    case 'compaction':
      return <CompactionRow item={row.item} />;
    case 'error':
      return <ErrorRow item={row.item} conversationId={conversationId} user={row.user} />;
    case 'end':
      return (
        <EndRow
          item={row.item}
          copyText={row.copyText}
          conversationId={conversationId}
          selectIds={row.selectIds}
        />
      );
    case 'working':
      return <WorkingRow />;
  }
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  timelineError: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginHorizontal: 20,
    marginTop: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 12,
    borderWidth: 1,
  },
  hidden: { opacity: 0 },
  toBottom: { position: 'absolute', alignSelf: 'center', bottom: 16 },
  toBottomBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
