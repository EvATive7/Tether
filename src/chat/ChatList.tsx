import { FlashList, type FlashListRef } from '@shopify/flash-list';
import ArrowDown from 'lucide-react-native/icons/arrow-down';
import { forwardRef, memo, useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';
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
import type { TimelineItem } from '@/types';
import { Tap } from '@/ui/Tap';
import { toast } from '@/ui/Toast';
import { Appear, CompactionRow, EndRow, ErrorRow, PermissionRow, ProcessRow, TextRow, UserRow, WorkingRow } from './Rows';
import { QuestionRow, isQuestionPermission } from './QuestionCard';
import { type Row, buildRows } from './timeline';
import { advanceList, initialDataReady, initialPosition, isStreamingChange, shouldFollow, type ListSnapshot } from './chat-list-state';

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

function readConversation(id: string): ListSnapshot {
  const state = useApp.getState();
  const conv = state.conversations[id];
  return {
    id, items: conv?.items ?? EMPTY_ITEMS, status: conv?.status ?? 'idle',
    loaded: !!conv?.creationKey || paseoDataRuntime.hasLoadedTimeline(id),
    offline: !!conv && state.hosts.some((host) => host.id === conv.hostId && !host.online),
  };
}

function useThrottledConversation(id: string, isNew = false) {
  const [view, setView] = useState(() => advanceList(undefined, readConversation(id), isNew));
  // A draft migration keeps the list mounted but must never expose the removed draft's empty state.
  const current = view.snapshot.id === id ? view : advanceList(view, readConversation(id));
  if (current !== view) setView(current);

  useLayoutEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let committed: ListSnapshot | undefined;
    let lastCommitAt = 0;
    const update = () => {
      if (!useApp.getState().conversations[id]) return;
      const next = readConversation(id);
      if (committed && committed.items === next.items && committed.status === next.status
        && committed.loaded === next.loaded && committed.offline === next.offline) return;
      const elapsed = performance.now() - lastCommitAt;
      if (committed && elapsed < STREAM_THROTTLE_MS && isStreamingChange(committed, next)) {
        timer ??= setTimeout(() => {
          timer = undefined;
          update();
        }, STREAM_THROTTLE_MS - elapsed);
        return;
      }
      clearTimeout(timer);
      timer = undefined;
      committed = next;
      lastCommitAt = performance.now();
      setView((prev) => prev.snapshot.id === id ? advanceList(prev, next) : prev);
    };
    const unsubscribe = useApp.subscribe(update);
    update();
    return () => {
      unsubscribe();
      clearTimeout(timer);
    };
  }, [id]);
  return current;
}

type Props = {
  conversationId: string;
  /** Animate even the first message in conversations created here. */
  isNew?: boolean;
  onScrolled: (scrolled: boolean) => void;
};

export function ChatList(props: Props) {
  const view = useThrottledConversation(props.conversationId, props.isNew);
  const timelineFailed = useApp((state) => state.timelineErrors[props.conversationId] === true);
  return <TimelineList {...props} view={view} timelineFailed={timelineFailed} />;
}

type ReadOnlySource = { loadOlder: () => Promise<void>; refresh: () => Promise<void> };

export function TimelineList({ conversationId, isNew, onScrolled, view, timelineFailed, readOnly }: Props & {
  view: ReturnType<typeof advanceList>;
  timelineFailed: boolean;
  readOnly?: ReadOnlySource;
}) {
  const { t } = useTranslation();
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const { snapshot: throttled, change, freshIds } = view;

  const rows = useMemo(() => buildRows(throttled.items, throttled.status), [throttled.items, throttled.status]);

  const listRef = useRef<FlashListRef<Row>>(null);
  const chatRef = useRef<KeyboardChatScrollViewRef | null>(null);

  // Position long conversations at the bottom offscreen to avoid a visible jump.
  const [initialReady, setInitialReady] = useState(() => !!isNew);
  const initialDoneRef = useRef(!!isNew);
  const userTouchedRef = useRef(false);
  // Follow updates near the bottom or after sending. Pause when scrolling up to read history.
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
  const loadingOlder = useRef<Promise<void> | null>(null);
  const initialFrame = useRef<number | null>(null);
  const followFrame = useRef<number | null>(null);
  const followTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const initialLoaded = initialDataReady(throttled, timelineFailed);
  const geometry = useRef({ rows: rows.length, loaded: initialLoaded });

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

  const cancelFollow = useCallback(() => {
    if (followFrame.current !== null) cancelAnimationFrame(followFrame.current);
    if (followTimer.current !== null) clearTimeout(followTimer.current);
    followFrame.current = null;
    followTimer.current = null;
  }, []);

  const followBottom = useCallback((animated: boolean) => {
    cancelFollow();
    const align = () => {
      followFrame.current = null;
      if (!autoFollowRef.current || (!animated && loadingOlder.current)) return;
      if (animated && scrollYRef.current + viewportRef.current * 2 < contentHRef.current) {
        listRef.current?.scrollToEnd({ animated: true });
        followTimer.current = setTimeout(() => {
          if (autoFollowRef.current && !loadingOlder.current) scrollToBottom(true);
        }, 60);
      } else {
        scrollToBottom(animated);
      }
    };
    // Wait for the list commit and native size report, never arm a future unrelated resize.
    followFrame.current = requestAnimationFrame(() => {
      followFrame.current = requestAnimationFrame(align);
    });
  }, [cancelFollow, scrollToBottom]);

  const settleInitialPosition = useCallback(() => {
    if (initialDoneRef.current || initialFrame.current !== null || !geometry.current.loaded) return;
    const check = () => {
      initialFrame.current = null;
      if (initialDoneRef.current) return;
      const { rows: count, loaded } = geometry.current;
      const list = listRef.current;
      const last = count ? list?.getLayout(count - 1) : undefined;
      // A stale padding-only content size can still be present on the first measured commit.
      if (last && last.y + last.height > contentHRef.current + 2) return;
      const bottomPad = Math.max(insetBottomRef.current, keyboardInsetRef.current);
      const action = initialPosition(loaded, count, !!last?.isHeightMeasured, viewportRef.current,
        contentHRef.current + bottomPad, scrollYRef.current);
      if (action === 'wait') return;
      if (action === 'align') {
        if (!last?.isHeightMeasured) list?.scrollToEnd({ animated: false });
        else scrollToBottom(false);
        return;
      }
      initialDoneRef.current = true;
      readySV.set(1);
      setInitialReady(true);
    };
    initialFrame.current = requestAnimationFrame(() => {
      initialFrame.current = requestAnimationFrame(check);
    });
  }, [readySV, scrollToBottom]);

  useLayoutEffect(() => {
    geometry.current = { rows: rows.length, loaded: initialLoaded };
    settleInitialPosition();
  }, [initialLoaded, rows, settleInitialPosition]);

  useLayoutEffect(() => () => {
    cancelFollow();
    if (initialFrame.current !== null) cancelAnimationFrame(initialFrame.current);
    initialFrame.current = null;
    loadingOlder.current = null;
  }, [conversationId, cancelFollow]);

  useLayoutEffect(() => {
    if (change.follow === 'send') {
      autoFollowRef.current = true;
      userTouchedRef.current = false;
    }
    if (initialDoneRef.current && shouldFollow(change.follow, autoFollowRef.current, !!loadingOlder.current)) {
      followBottom(change.follow === 'send');
    }
  }, [change, followBottom]);

  const loadOlder = useCallback(() => {
    if (!initialDoneRef.current || !geometry.current.loaded || !geometry.current.rows || loadingOlder.current) return;
    cancelFollow();
    const request = readOnly ? readOnly.loadOlder() : paseoDataRuntime.loadOlder(conversationId);
    loadingOlder.current = request;
    void request.catch(() => {
      if (loadingOlder.current === request) toast(t('chat.historyFailed'));
    }).finally(() => {
      if (loadingOlder.current === request) loadingOlder.current = null;
    });
  }, [conversationId, cancelFollow, t, readOnly]);

  useLayoutEffect(() => {
    if (!initialReady || !initialLoaded || timelineFailed) return;
    // FlashList may have reported the start before the first page was ready, with no room to drag.
    const frame = requestAnimationFrame(() => {
      if (contentHRef.current > 0 && contentHRef.current <= viewportRef.current) loadOlder();
    });
    return () => cancelAnimationFrame(frame);
  }, [initialReady, initialLoaded, timelineFailed, loadOlder]);

  // Fade the jump button by distance on the UI thread. Avoid scaling and elevation artifacts.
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
    followBottom(true);
  }, [followBottom]);

  const onInsetBottomChange = useCallback(
    (bottom: number) => {
      if (insetBottomRef.current === bottom) return;
      insetBottomRef.current = bottom;
      if (initialDoneRef.current && autoFollowRef.current && contentHRef.current + bottom > viewportRef.current) {
        followBottom(false);
      }
    },
    [followBottom],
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
    ({ item }: { item: Row }) => {
      const anchor = item.type === 'process' ? item.items[0] : item.type === 'working' ? undefined : item.item;
      return <RowView row={item} conversationId={readOnly ? undefined : conversationId} fresh={!!anchor && freshIds.has(anchor.id)} />;
    },
    [conversationId, freshIds, readOnly],
  );

  return (
    <View
      style={[styles.root, !initialReady && styles.hidden]}
      pointerEvents={initialReady ? 'auto' : 'none'}
      onLayout={(e: LayoutChangeEvent) => {
        const h = e.nativeEvent.layout.height;
        if (h === viewportRef.current) return;
        viewportRef.current = h;
        viewportHSV.set(h);
        settleInitialPosition();
        if (initialDoneRef.current && autoFollowRef.current && contentHRef.current + keyboardInsetRef.current > h) {
          followBottom(false);
        }
      }}
    >
      {timelineFailed ? (
        <Tap
          onPress={() => readOnly ? void readOnly.refresh() : paseoDataRuntime.retryOpenTimeline(conversationId)}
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
          contentHRef.current = h;
          contentHSV.set(h);
          settleInitialPosition();
        }}
        onCommitLayoutEffect={settleInitialPosition}
        onScrollBeginDrag={() => {
          userTouchedRef.current = true;
          cancelFollow();
          if (scrollYRef.current <= viewportRef.current * 0.15) loadOlder();
        }}
        onStartReached={loadOlder}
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
          settleInitialPosition();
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
      {/* Move with the composer to stay above the keyboard. */}
      <KeyboardStickyView offset={{ closed: 0, opened: insets.bottom }} style={styles.toBottom} pointerEvents="box-none">
        <Animated.View style={btnStyle} pointerEvents={btnInteractive ? 'auto' : 'none'}>
          <Tap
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

/** timeline.ts caches rows by item so memo skips unchanged rows. */
const RowView = memo(function RowView({
  row,
  conversationId,
  fresh,
}: {
  row: Row;
  conversationId?: string;
  fresh: boolean;
}) {
  return <Appear fresh={fresh}>{renderRow(row, conversationId)}</Appear>;
});

function renderRow(row: Row, conversationId?: string) {
  switch (row.type) {
    case 'user':
      return <UserRow item={row.item} conversationId={conversationId} />;
    case 'process':
      return <ProcessRow items={row.items} running={row.running} conversationId={conversationId} />;
    case 'text':
      return <TextRow text={row.item.text} streaming={row.item.streaming} streamKey={row.item.id} />;
    case 'permission':
      if (!conversationId) return null;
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
          selectIds={conversationId ? row.selectIds : undefined}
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
