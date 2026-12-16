import { router } from 'expo-router';
import type { TFunction } from 'i18next';
import Folder from 'lucide-react-native/icons/folder';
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
import { useContextLabel } from './context-label';
import { emptyStateOffset } from './empty-state-offset';
import { Mark } from './Mark';
import { SubagentBar } from './SubagentBar';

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
  // Compare new selector objects with useShallow to prevent infinite renders in zustand v5.
  const filesTarget = useApp(useShallow((s) => {
    const conversation = s.activeId ? s.conversations[s.activeId] : undefined;
    if (!conversation) return null;
    const workspace = s.workspaces.find((entry) => entry.id === conversation.workspaceId);
    return workspace?.path ? { hostId: conversation.hostId, cwd: workspace.path } : null;
  }));
  const [scrolled, setScrolled] = useState(false);
  // Track the session created on first send to avoid remounting the composer and losing the keyboard.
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
      // Generate empty-message titles in the current language. Saved titles stay as user data.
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

  // KeyboardStickyView moves only the composer. Move the empty state by half the keyboard offset
  // to keep the logo, greeting and pills centered between the header and raised composer.
  const { height: keyboardHeight, progress: keyboardProgress } = useReanimatedKeyboardAnimation();
  const emptyTop = useSharedValue(0);
  const emptyStyle = useAnimatedStyle(() => {
    const composerShift = keyboardHeight.get() + interpolate(keyboardProgress.get(), [0, 1], [0, insets.bottom]);
    return { transform: [{ translateY: emptyStateOffset(composerShift, emptyTop.get()) }] };
  });

  return (
    <View style={styles.root}>
      {/* Header */}
      <View
        style={[styles.header, { paddingTop: insets.top }]}
        onStartShouldSetResponder={() => true}
        onResponderRelease={dismissKeyboard}
      >
        <Tap onPress={onOpenDrawer} style={styles.iconBtn} accessibilityLabel={t('chat.openDrawer')}>
          <Menu size={22} color={c.text} strokeWidth={1.9} />
        </Tap>
        <View
          accessible
          accessibilityRole="header"
          style={styles.titleWrap}
          accessibilityLabel={t('chat.headerTitle', { title: title || t('chat.untitled'), scope: label })}
        >
          <Text numberOfLines={1} style={[type.title, { color: c.text, fontWeight: '600' }]}>
            {title || t('chat.untitled')}
          </Text>
          <Text numberOfLines={1} style={[type.micro, styles.subtitle, { color: c.textTertiary }]}>
            {label}
          </Text>
        </View>
        <Tap
          onPress={withKeyboardDismiss(() => {
            if (filesTarget) router.push({ pathname: '/files', params: filesTarget });
          })}
          style={[styles.iconBtn, { opacity: filesTarget ? 1 : 0.35 }]}
          disabled={!filesTarget}
          accessibilityLabel={t('files.title')}
        >
          <Folder size={21} color={c.text} strokeWidth={1.9} />
        </Tap>
        <Tap
          onPress={withKeyboardDismiss(() => open(null))}
          style={[styles.iconBtn, { opacity: activeId ? 1 : 0.35 }]}
          disabled={!activeId}
          accessibilityLabel={t('chat.newChat')}
        >
          <SquarePen size={21} color={c.text} strokeWidth={1.9} />
        </Tap>
        <Animated.View style={[styles.headerBorder, { backgroundColor: c.border }, borderStyle]} />
      </View>

      {/* Content */}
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
                <Tap onPress={withKeyboardDismiss(() => router.push('/context'))} style={[styles.ctxPill, { backgroundColor: c.elevated }]}>
                  <Text numberOfLines={1} style={[type.caption, { color: c.textSecondary, flexShrink: 1 }]}>
                    {t('chat.startIn', { scope: label })}
                  </Text>
                </Tap>
              ) : (
                <Tap onPress={withKeyboardDismiss(() => router.push('/scan'))} style={[styles.ctxPill, { backgroundColor: c.elevated }]}>
                  <QrCode size={14} color={c.accent} />
                  <Text style={[type.caption, { color: c.accent, fontWeight: '600' }]}>{t('host.addByScan')}</Text>
                </Tap>
              )}
            </Animated.View>
          </Animated.View>
        )}
      </View>

      {/* Move the composer with the keyboard. */}
      <KeyboardStickyView offset={{ closed: 0, opened: insets.bottom }}>
        {activeId ? <SubagentBar key={`subagents:${activeId}`} id={activeId} /> : null}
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
  titleWrap: { flex: 1, alignItems: 'flex-start', paddingHorizontal: 6 },
  subtitle: { marginTop: 1 },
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
