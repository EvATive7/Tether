import { ChevronDown, Menu, SquarePen } from 'lucide-react-native';
import { useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { KeyboardStickyView } from 'react-native-keyboard-controller';
import Animated, { FadeIn, useAnimatedStyle, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ChatList } from '@/chat/ChatList';
import { Composer } from '@/chat/Composer';
import { MessageActions } from '@/chat/MessageActions';
import * as agent from '@/mock/agent';
import { useApp } from '@/store/app';
import type { Attachment } from '@/types';
import { radius, type, useTheme } from '@/theme';
import { Tap } from '@/ui/Tap';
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
  const { label } = useContextLabel();
  const [ctxOpen, setCtxOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const [prefill, setPrefill] = useState<{ text: string; n: number }>();

  const running = status === 'running' || status === 'permission';

  const onSend = (text: string, attachments: Attachment[]) => {
    let id = activeId;
    if (!id) {
      const first = text.split('\n')[0].trim();
      const t = first ? (first.length > 22 ? `${first.slice(0, 22)}…` : first) : attachments[0]?.kind === 'image' ? '图片' : '文件';
      id = createConversation(t);
    }
    agent.send(id, text, attachments);
  };

  const borderStyle = useAnimatedStyle(() => ({ opacity: withTiming(scrolled && activeId ? 1 : 0, { duration: 160 }) }));

  return (
    <View style={[styles.root, { backgroundColor: c.bg }]}>
      {/* 顶栏 */}
      <View style={[styles.header, { paddingTop: insets.top }]}>
        <Tap haptics="tap" onPress={onOpenDrawer} style={styles.iconBtn} accessibilityLabel="打开会话列表">
          <Menu size={22} color={c.text} strokeWidth={1.9} />
        </Tap>
        <Tap scale={0.97} haptics="tap" onPress={() => setCtxOpen(true)} style={styles.titleWrap}>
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
            <ChatList conversationId={activeId} onScrolled={setScrolled} />
          </Animated.View>
        ) : (
          <Animated.View key="empty" entering={FadeIn.duration(220)} style={styles.empty}>
            <Mark size={40} />
            <Text style={[type.greeting, styles.greeting, { color: c.text }]}>{greeting()}</Text>
            <Tap haptics="tap" onPress={() => setCtxOpen(true)} style={[styles.ctxPill, { backgroundColor: c.elevated }]}>
              <Text style={[type.caption, { color: c.textSecondary }]}>在 {label} 中开始</Text>
              <ChevronDown size={13} color={c.textTertiary} />
            </Tap>
          </Animated.View>
        )}
      </View>

      {/* 输入区随键盘移动 */}
      <KeyboardStickyView offset={{ closed: 0, opened: insets.bottom }}>
        {!activeId ? (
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
          key={activeId ?? 'new'}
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
