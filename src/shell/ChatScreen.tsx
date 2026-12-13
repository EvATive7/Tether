import { router } from 'expo-router';
import type { TFunction } from 'i18next';
import ChevronDown from 'lucide-react-native/icons/chevron-down';
import FolderTree from 'lucide-react-native/icons/folder-tree';
import Menu from 'lucide-react-native/icons/menu';
import QrCode from 'lucide-react-native/icons/qr-code';
import SquarePen from 'lucide-react-native/icons/square-pen';
import { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { KeyboardStickyView, useReanimatedKeyboardAnimation } from 'react-native-keyboard-controller';
import Animated, { FadeIn, interpolate, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useShallow } from 'zustand/react/shallow';

import { AgentErrorBanner } from '@/chat/AgentErrorBanner';
import { ChatList } from '@/chat/ChatList';
import { findRetryableUserMessage, shouldPreserveComposerInstance } from '@/chat/composer-behavior';
import { Composer } from '@/chat/Composer';
import { paseoDataRuntime } from '@/paseo/data-runtime';
import { useApp } from '@/store/app';
import type { Attachment } from '@/types';
import { radius, type, useTheme } from '@/theme';
import { dismissKeyboard, withKeyboardDismiss } from '@/ui/keyboard';
import { Tap } from '@/ui/Tap';
import { toast } from '@/ui/Toast';
import { ContextSheet, useContextLabel } from './ContextSheet';
import { emptyStateOffset } from './empty-state-offset';
import { Mark } from './Mark';

export function ChatScreen({ onOpenDrawer }: { onOpenDrawer: () => void }) {
  const { t } = useTranslation();
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const activeId = useApp((s) => s.activeId);
  const title = useApp((s) => (s.activeId ? s.conversations[s.activeId]?.title : undefined));
  const localDraftId = useApp((s) => (s.activeId ? s.conversations[s.activeId]?.localDraftId : undefined));
  const status = useApp((s) => (s.activeId ? s.conversations[s.activeId]?.status : 'idle'));
  const open = useApp((s) => s.open);
  const createConversation = useApp((s) => s.createConversation);
  const { host, label } = useContextLabel();
  // selector 返回新对象，必须用 useShallow 比较，否则 zustand v5 每次都判定变化而无限重渲染。
  const filesTarget = useApp(useShallow((s) => {
    const conversation = s.activeId ? s.conversations[s.activeId] : undefined;
    if (!conversation) return null;
    const workspace = s.workspaces.find((entry) => entry.id === conversation.workspaceId);
    return workspace?.path ? { hostId: conversation.hostId, cwd: workspace.path } : null;
  }));
  const [ctxOpen, setCtxOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  // 新对话发出第一条消息时会创建会话；记下它，避免输入框因 key 变化重新挂载（键盘会被收起）
  const [created, setCreated] = useState<string | null>(null);
  const [composerKey, setComposerKey] = useState(activeId ?? 'new');
  const [shownId, setShownId] = useState(activeId);
  if (activeId !== shownId) {
    setShownId(activeId);
    setScrolled(false);
    const preserveComposer = shouldPreserveComposerInstance(created, activeId, localDraftId);
    if (!preserveComposer) {
      setComposerKey(activeId ?? 'new');
      if (created) setCreated(null);
    }
  }

  const running = status === 'running' || status === 'permission';
  const listKey = activeId ? (localDraftId && created === localDraftId ? localDraftId : activeId) : null;
  const isNewConversation = !!activeId && (activeId === created || (!!localDraftId && localDraftId === created));

  const onSend = async (
    text: string,
    attachments: Attachment[],
    onAttachmentUpdate: (id: string, update: Partial<Attachment>) => void,
  ): Promise<void> => {
    if (!host) throw new Error('host_not_configured');
    let id = activeId;
    if (!id) {
      const first = text.split('\n')[0].trim();
      // 没有正文时按当前语言生成默认标题（落库后就是用户数据，不再重新翻译）。
      const title = first
        ? (first.length > 22 ? `${first.slice(0, 22)}…` : first)
        : attachments[0]?.kind === 'image'
          ? t('chat.imageTitle')
          : t('chat.fileTitle');
      id = createConversation(title);
      setCreated(id);
    }
    const conversation = useApp.getState().conversations[id];
    const failed = findRetryableUserMessage(conversation, text, attachments);
    if (failed) {
      await paseoDataRuntime.retrySend(id, failed.id, onAttachmentUpdate);
    } else {
      await paseoDataRuntime.send(id, text, attachments, onAttachmentUpdate);
    }
  };

  const borderOpacity = useSharedValue(0);
  useEffect(() => {
    borderOpacity.set(withTiming(scrolled && activeId ? 1 : 0, { duration: 160 }));
  }, [scrolled, activeId, borderOpacity]);
  const borderStyle = useAnimatedStyle(() => ({ opacity: borderOpacity.get() }));

  // 空状态跟着键盘上移：KeyboardStickyView 只平移输入框、body 高度不变，所以这里用同一份键盘
  // 动画值取一半位移，让 logo、问候语和 pill 始终在「顶栏 ↔ 抬起后的输入框」之间居中。
  const { height: keyboardHeight, progress: keyboardProgress } = useReanimatedKeyboardAnimation();
  const emptyTop = useSharedValue(0);
  const emptyStyle = useAnimatedStyle(() => {
    const composerShift = keyboardHeight.get() + interpolate(keyboardProgress.get(), [0, 1], [0, insets.bottom]);
    return { transform: [{ translateY: emptyStateOffset(composerShift, emptyTop.get()) }] };
  });

  return (
    <View style={styles.root}>
      {/* 顶栏 */}
      <View
        style={[styles.header, { paddingTop: insets.top }]}
        onStartShouldSetResponder={() => true}
        onResponderRelease={dismissKeyboard}
      >
        <Tap haptics="tap" onPress={onOpenDrawer} style={styles.iconBtn} accessibilityLabel={t('chat.openDrawer')}>
          <Menu size={22} color={c.text} strokeWidth={1.9} />
        </Tap>
        <Tap
          scale={0.97}
          haptics="tap"
          onPress={withKeyboardDismiss(() => setCtxOpen(true))}
          style={styles.titleWrap}
          accessibilityLabel={t('chat.headerTitle', { title: title || t('chat.untitled'), scope: label })}
        >
          <Text numberOfLines={1} style={[type.title, { color: c.text, fontWeight: '600' }]}>
            {title || t('chat.untitled')}
          </Text>
          <View style={styles.subtitle}>
            <Text numberOfLines={1} style={[type.caption, { color: c.textTertiary }]}>
              {label}
            </Text>
            <ChevronDown size={13} color={c.textTertiary} />
          </View>
        </Tap>
        <Tap
          haptics="tap"
          onPress={withKeyboardDismiss(() => {
            if (filesTarget) router.push({ pathname: '/files', params: filesTarget });
          })}
          style={[styles.iconBtn, { opacity: filesTarget ? 1 : 0.35 }]}
          disabled={!filesTarget}
          accessibilityLabel={t('files.title')}
        >
          <FolderTree size={21} color={c.text} strokeWidth={1.9} />
        </Tap>
        <Tap
          haptics="tap"
          onPress={withKeyboardDismiss(() => open(null))}
          style={[styles.iconBtn, { opacity: activeId ? 1 : 0.35 }]}
          disabled={!activeId}
          accessibilityLabel={t('chat.newChat')}
        >
          <SquarePen size={21} color={c.text} strokeWidth={1.9} />
        </Tap>
        <Animated.View style={[styles.headerBorder, { backgroundColor: c.border }, borderStyle]} />
      </View>

      {/* 内容 */}
      <View style={styles.body}>
        {activeId ? (
          <Animated.View
            key={listKey ?? activeId}
            entering={isNewConversation ? undefined : FadeIn.duration(120)}
            style={styles.body}
          >
            <ChatList conversationId={activeId} isNew={isNewConversation} onScrolled={setScrolled} />
          </Animated.View>
        ) : (
          <Animated.View key="empty" entering={FadeIn.duration(180)} style={styles.empty}>
            <Animated.View
              style={[styles.emptyContent, emptyStyle]}
              onLayout={(event) => emptyTop.set(event.nativeEvent.layout.y)}
            >
              <Mark size={40} />
              <Text style={[type.greeting, styles.greeting, { color: c.text }]}>{greeting(t)}</Text>
              {host ? (
                <Tap haptics="tap" onPress={withKeyboardDismiss(() => setCtxOpen(true))} style={[styles.ctxPill, { backgroundColor: c.elevated }]}>
                  <Text numberOfLines={1} style={[type.caption, { color: c.textSecondary, flexShrink: 1 }]}>
                    {t('chat.startIn', { scope: label })}
                  </Text>
                  <ChevronDown size={13} color={c.textTertiary} />
                </Tap>
              ) : (
                <Tap haptics="tap" onPress={withKeyboardDismiss(() => router.push('/scan'))} style={[styles.ctxPill, { backgroundColor: c.elevated }]}>
                  <QrCode size={14} color={c.accent} />
                  <Text style={[type.caption, { color: c.accent, fontWeight: '600' }]}>{t('host.addByScan')}</Text>
                </Tap>
              )}
            </Animated.View>
          </Animated.View>
        )}
      </View>

      {/* 输入区随键盘移动 */}
      <KeyboardStickyView offset={{ closed: 0, opened: insets.bottom }}>
        <AgentErrorBanner conversationId={activeId ?? undefined} />
        <Composer
          conversationId={activeId ?? undefined}
          running={running}
          key={composerKey}
          onSend={onSend}
          onStop={() => {
            if (!activeId) return;
            void paseoDataRuntime.cancel(activeId).catch((error: unknown) => {
              toast(error instanceof Error && error.message === 'paseo_upload_not_cancellable'
                ? t('chat.cancelUpload')
                : t('chat.stopFailed'));
            });
          }}
        />
      </KeyboardStickyView>

      <ContextSheet visible={ctxOpen} onClose={() => setCtxOpen(false)} />
    </View>
  );
}

function greeting(t: TFunction) {
  const h = new Date().getHours();
  if (h < 5) return t('chat.greetingNight');
  if (h < 11) return t('chat.greetingMorning');
  if (h < 14) return t('chat.greetingNoon');
  if (h < 18) return t('chat.greetingAfternoon');
  return t('chat.greetingEvening');
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 6, paddingBottom: 6 },
  headerBorder: { position: 'absolute', left: 0, right: 0, bottom: 0, height: StyleSheet.hairlineWidth },
  iconBtn: { width: 46, height: 46, alignItems: 'center', justifyContent: 'center' },
  titleWrap: { flex: 1, alignItems: 'center', paddingHorizontal: 6 },
  subtitle: { flexDirection: 'row', alignItems: 'center', gap: 2, marginTop: 1 },
  body: { flex: 1 },
  empty: { flex: 1, justifyContent: 'center', paddingHorizontal: 24, paddingBottom: 40 },
  emptyContent: { alignSelf: 'stretch', alignItems: 'center', gap: 14 },
  greeting: { letterSpacing: 0.5, textAlign: 'center', paddingHorizontal: 4 },
  ctxPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 12,
    paddingVertical: 6,
    marginHorizontal: 8,
    borderRadius: radius.pill,
  },
});
