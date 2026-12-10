import { router } from 'expo-router';
import { ChevronDown, Menu, QrCode, SquarePen } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { ScrollView } from 'react-native-gesture-handler';
import { KeyboardStickyView } from 'react-native-keyboard-controller';
import Animated, { FadeIn, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ChatList } from '@/chat/ChatList';
import { Composer } from '@/chat/Composer';
import { MessageActions } from '@/chat/MessageActions';
import * as agent from '@/mock/agent';
import { useApp } from '@/store/app';
import type { Attachment } from '@/types';
import { radius, type, useTheme } from '@/theme';
import { Tap } from '@/ui/Tap';
import { toast } from '@/ui/Toast';
import { ContextSheet, useContextLabel } from './ContextSheet';
import { Mark } from './Mark';

const suggestions = ['看看工作区有什么未提交的改动', '这周有哪些任务要完成？', '检查本机组件是否就位'];

export function ChatScreen({ onOpenDrawer }: { onOpenDrawer: () => void }) {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const activeId = useApp((s) => s.activeId);
  const title = useApp((s) => (s.activeId ? s.conversations[s.activeId]?.title : undefined));
  const status = useApp((s) => (s.activeId ? s.conversations[s.activeId]?.status : 'idle'));
  const open = useApp((s) => s.open);
  const createConversation = useApp((s) => s.createConversation);
  const { host, label } = useContextLabel();
  const [ctxOpen, setCtxOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const [prefill, setPrefill] = useState<{ text: string; n: number }>();
  // 新对话发出第一条消息时会创建会话；记下它，避免输入框因 key 变化重新挂载（键盘会被收起）
  const [created, setCreated] = useState<string | null>(null);
  const [composerKey, setComposerKey] = useState(activeId ?? 'new');
  const [shownId, setShownId] = useState(activeId);
  if (activeId !== shownId) {
    setShownId(activeId);
    setScrolled(false);
    if (!(shownId === null && activeId === created)) {
      setComposerKey(activeId ?? 'new');
      if (created) setCreated(null);
    }
  }

  const running = status === 'running' || status === 'permission';

  const onSend = (text: string, attachments: Attachment[]) => {
    if (!host) {
      toast('请先扫码添加电脑');
      return;
    }
    let id = activeId;
    if (!id) {
      const first = text.split('\n')[0].trim();
      const t = first ? (first.length > 22 ? `${first.slice(0, 22)}…` : first) : attachments[0]?.kind === 'image' ? '图片' : '文件';
      id = createConversation(t);
      setCreated(id);
    }
    agent.send(id, text, attachments);
  };

  const borderOpacity = useSharedValue(0);
  useEffect(() => {
    borderOpacity.set(withTiming(scrolled && activeId ? 1 : 0, { duration: 160 }));
  }, [scrolled, activeId, borderOpacity]);
  const borderStyle = useAnimatedStyle(() => ({ opacity: borderOpacity.get() }));

  return (
    <View style={[styles.root, { backgroundColor: c.bg }]}>
      {/* 顶栏 */}
      <View style={[styles.header, { paddingTop: insets.top }]}>
        <Tap haptics="tap" onPress={onOpenDrawer} style={styles.iconBtn} accessibilityLabel="打开会话列表">
          <Menu size={22} color={c.text} strokeWidth={1.9} />
        </Tap>
        <Tap
          scale={0.97}
          haptics="tap"
          onPress={() => setCtxOpen(true)}
          style={styles.titleWrap}
          accessibilityLabel={`${title ?? '新对话'}，${label}，点按切换电脑与工作区`}
        >
          <Text numberOfLines={1} style={[type.title, { color: c.text, fontWeight: '600' }]}>
            {title ?? '新对话'}
          </Text>
          <View style={styles.subtitle}>
            <Text numberOfLines={1} style={[type.caption, { color: c.textTertiary }]}>
              {label}
            </Text>
            <ChevronDown size={13} color={c.textTertiary} />
          </View>
        </Tap>
        <Tap
          haptics="light"
          onPress={() => open(null)}
          style={[styles.iconBtn, { opacity: activeId ? 1 : 0.35 }]}
          disabled={!activeId}
          accessibilityLabel="新对话"
        >
          <SquarePen size={21} color={c.text} strokeWidth={1.9} />
        </Tap>
        <Animated.View style={[styles.headerBorder, { backgroundColor: c.border }, borderStyle]} />
      </View>

      {/* 内容 */}
      <View style={styles.body}>
        {activeId ? (
          <Animated.View key={activeId} entering={FadeIn.duration(180)} style={styles.body}>
            <ChatList conversationId={activeId} isNew={activeId === created} onScrolled={setScrolled} />
          </Animated.View>
        ) : (
          <Animated.View key="empty" entering={FadeIn.duration(220)} style={styles.empty}>
            <Mark size={40} />
            <Text style={[type.greeting, styles.greeting, { color: c.text }]}>{greeting()}</Text>
            {host ? (
              <Tap haptics="tap" onPress={() => setCtxOpen(true)} style={[styles.ctxPill, { backgroundColor: c.elevated }]}>
                <Text numberOfLines={1} style={[type.caption, { color: c.textSecondary, flexShrink: 1 }]}>
                  在 {label} 中开始
                </Text>
                <ChevronDown size={13} color={c.textTertiary} />
              </Tap>
            ) : (
              <Tap haptics="tap" onPress={() => router.push('/scan')} style={[styles.ctxPill, { backgroundColor: c.elevated }]}>
                <QrCode size={14} color={c.accent} />
                <Text style={[type.caption, { color: c.accent, fontWeight: '600' }]}>扫码添加电脑</Text>
              </Tap>
            )}
          </Animated.View>
        )}
      </View>

      {/* 输入区随键盘移动 */}
      <KeyboardStickyView offset={{ closed: 0, opened: insets.bottom }}>
        {!activeId && host ? (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={styles.suggestions}
          >
            {suggestions.map((s) => (
              <Tap
                key={s}
                haptics="tap"
                onPress={() => setPrefill({ text: s, n: Date.now() })}
                style={[styles.suggestion, { borderColor: c.border, backgroundColor: c.surface }]}
              >
                <Text style={[type.bodySmall, { color: c.textSecondary }]}>{s}</Text>
              </Tap>
            ))}
          </ScrollView>
        ) : null}
        <Composer
          running={running}
          key={composerKey}
          prefill={prefill}
          onSend={onSend}
          onStop={() => activeId && agent.cancel(activeId)}
        />
      </KeyboardStickyView>

      <ContextSheet visible={ctxOpen} onClose={() => setCtxOpen(false)} />
      <MessageActions />
    </View>
  );
}

function greeting() {
  const h = new Date().getHours();
  if (h < 5) return '夜深了';
  if (h < 11) return '早上好';
  if (h < 14) return '中午好';
  if (h < 18) return '下午好';
  return '晚上好';
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 6, paddingBottom: 6 },
  headerBorder: { position: 'absolute', left: 0, right: 0, bottom: 0, height: StyleSheet.hairlineWidth },
  iconBtn: { width: 46, height: 46, alignItems: 'center', justifyContent: 'center' },
  titleWrap: { flex: 1, alignItems: 'center', paddingHorizontal: 6 },
  subtitle: { flexDirection: 'row', alignItems: 'center', gap: 2, marginTop: 1 },
  body: { flex: 1 },
  empty: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingBottom: 40, gap: 14 },
  greeting: { letterSpacing: 0.5 },
  ctxPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 12,
    paddingVertical: 6,
    marginHorizontal: 32,
    borderRadius: radius.pill,
  },
  suggestions: { gap: 8, paddingHorizontal: 12, paddingBottom: 10 },
  suggestion: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.pill,
    paddingHorizontal: 14,
    paddingVertical: 9,
  },
});
