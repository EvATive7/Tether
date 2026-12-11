import { Image } from 'expo-image';
import { ArrowUp, ChevronDown, Plus, Square, X } from 'lucide-react-native';
import { type ComponentRef, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, TextInput, View } from 'react-native';
import { ScrollView } from 'react-native-gesture-handler';
import Animated, {
  Easing,
  FadeIn,
  FadeOut,
  interpolateColor,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { useTranslation } from 'react-i18next';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';

import { configLabel, useActiveConfig, useApp } from '@/store/app';
import type { Attachment } from '@/types';
import { findRetryableUserMessage } from './composer-behavior';
import { radius, type, useTheme } from '@/theme';
import { haptic } from '@/ui/haptics';
import { withKeyboardDismiss } from '@/ui/keyboard';
import { Tap } from '@/ui/Tap';
import { toast } from '@/ui/Toast';
import { AttachSheet } from './AttachSheet';
import { ModelSheet } from './ModelSheet';

type AttachmentUpdate = (id: string, update: Partial<Attachment>) => void;
type Props = {
  running: boolean;
  onSend: (text: string, attachments: Attachment[], onAttachmentUpdate: AttachmentUpdate) => Promise<void>;
  onStop: () => void;
};

export function Composer({ running, onSend, onStop }: Props) {
  const { t } = useTranslation();
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const { config } = useActiveConfig();
  const activeConversation = useApp((state) => state.activeId ? state.conversations[state.activeId] : undefined);
  const inputRef = useRef<ComponentRef<typeof TextInput>>(null);
  const sendInFlight = useRef(false);
  const [text, setText] = useState('');
  const [focused, setFocused] = useState(false);
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [attachOpen, setAttachOpen] = useState(false);
  const [modelOpen, setModelOpen] = useState(false);
  const [sending, setSending] = useState(false);

  const addAttachments = (list: Attachment[]) => setAttachments((current) => [...current, ...list]);
  const hasContent = text.trim().length > 0 || attachments.length > 0;
  const retrying = !!findRetryableUserMessage(activeConversation, text.trim(), attachments);
  const reading = attachments.some((attachment) => attachment.uploadStatus === 'reading');
  // Paseo 0.20.3 exposes no network-upload progress or safe cancellation hook.
  const mode: 'send' | 'stop' | 'idle' | 'busy' = sending
    ? reading ? 'stop' : 'busy'
    : hasContent ? 'send' : running ? 'stop' : 'idle';

  const send = async () => {
    if (!hasContent || sendInFlight.current) return;
    sendInFlight.current = true;
    const draftText = text;
    const messageText = text.trim();
    const sentAttachmentIds = new Set(attachments.map((attachment) => attachment.id));
    haptic.light();
    setSending(true);
    try {
      await onSend(messageText, attachments, (id, update) => {
        setAttachments((current) => current.map((attachment) => attachment.id === id ? { ...attachment, ...update } : attachment));
      });
      setText((current) => current === draftText ? '' : current);
      setAttachments((current) => current.filter((attachment) => !sentAttachmentIds.has(attachment.id)));
    } catch (error) {
      if (error instanceof Error && error.message === 'attachment_upload_canceled') return;
      if (error instanceof Error && error.message === 'host_not_configured') toast(t('error.host_not_configured'));
      else toast(t('composer.sendFailed'));
    } finally {
      sendInFlight.current = false;
      setSending(false);
    }
  };

  return (
    <View style={{ paddingBottom: insets.bottom + 8, backgroundColor: c.bg }}>
      <Svg pointerEvents="none" style={styles.fade} width="100%" height={20}>
        <Defs>
          <LinearGradient id="fade" x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor={c.bg} stopOpacity={0} />
            <Stop offset="1" stopColor={c.bg} stopOpacity={1} />
          </LinearGradient>
        </Defs>
        <Rect width="100%" height="20" fill="url(#fade)" />
      </Svg>

      <View style={[styles.box, { backgroundColor: c.surface, borderColor: focused ? c.borderStrong : c.border }]}>
        {attachments.length > 0 ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.attachRow} keyboardShouldPersistTaps="handled">
            {attachments.map((attachment) => (
              <Animated.View key={attachment.id} entering={FadeIn.duration(150)} exiting={FadeOut.duration(120)}>
                <AttachmentThumb
                  attachment={attachment}
                  disabled={sending}
                  onRemove={() => setAttachments((current) => current.filter((entry) => entry.id !== attachment.id))}
                />
              </Animated.View>
            ))}
          </ScrollView>
        ) : null}

        <TextInput
          ref={inputRef}
          value={text}
          onChangeText={setText}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          placeholder={running ? t('composer.placeholderRunning') : t('composer.placeholderIdle')}
          placeholderTextColor={c.textTertiary}
          multiline
          style={[styles.input, type.body, { color: c.text }]}
          cursorColor={c.accent}
          selectionColor={c.selection}
          selectionHandleColor={c.accent}
          textAlignVertical="top"
        />

        <View style={styles.bar}>
          <Tap
            haptics="tap"
            onPress={withKeyboardDismiss(() => setAttachOpen(true))}
            disabled={sending}
            style={[styles.roundBtn, { backgroundColor: c.elevated, opacity: sending ? 0.45 : 1 }]}
            accessibilityLabel={t('composer.addAttachment')}
          >
            <Plus size={19} color={c.text} strokeWidth={2} />
          </Tap>
          <Tap
            haptics="tap"
            onPress={withKeyboardDismiss(() => setModelOpen(true))}
            style={[styles.modelChip, { backgroundColor: c.elevated }]}
            accessibilityLabel={t('composer.switchModel')}
          >
            <Text style={[type.caption, { color: c.textSecondary, fontWeight: '600' }]} numberOfLines={1}>
              {configLabel(config) ?? t('composer.selectModel')}
            </Text>
            <ChevronDown size={14} color={c.textTertiary} strokeWidth={2} />
          </Tap>
          <View style={{ flex: 1 }} />
          <SendButton mode={mode} retrying={retrying} onSend={() => void send()} onStop={() => { haptic.light(); onStop(); }} />
        </View>
      </View>

      <AttachSheet visible={attachOpen} onClose={() => setAttachOpen(false)} onPicked={addAttachments} />
      <ModelSheet visible={modelOpen} onClose={() => setModelOpen(false)} />
    </View>
  );
}

function SendButton({ mode, retrying, onSend, onStop }: { mode: 'send' | 'stop' | 'idle' | 'busy'; retrying: boolean; onSend: () => void; onStop: () => void }) {
  const { t } = useTranslation();
  const { c } = useTheme();
  const active = useSharedValue(mode === 'idle' ? 0 : 1);
  useEffect(() => {
    active.set(withTiming(mode === 'idle' ? 0 : 1, { duration: 140, easing: Easing.out(Easing.cubic) }));
  }, [mode, active]);
  const st = useAnimatedStyle(() => ({
    backgroundColor: interpolateColor(active.get(), [0, 1], [c.elevated, c.ink]),
  }));
  const iconColor = mode === 'idle' ? c.textTertiary : c.onInk;
  return (
    <Tap
      disabled={mode === 'idle' || mode === 'busy'}
      onPress={mode === 'stop' ? onStop : onSend}
      scale={0.93}
      accessibilityLabel={mode === 'stop'
        ? t('composer.stop')
        : mode === 'busy'
          ? t('composer.sending')
          : retrying
            ? t('composer.retry')
            : t('composer.send')}
    >
      <Animated.View style={[styles.send, st]}>
        {mode === 'stop' ? (
          <Square size={12} color={iconColor} fill={iconColor} />
        ) : mode === 'busy' ? (
          <ActivityIndicator size="small" color={iconColor} />
        ) : (
          <ArrowUp size={18} color={iconColor} strokeWidth={2.4} />
        )}
      </Animated.View>
    </Tap>
  );
}

function AttachmentThumb({
  attachment,
  onRemove,
  disabled,
}: {
  attachment: Attachment;
  onRemove: () => void;
  disabled: boolean;
}) {
  const { t } = useTranslation();
  const { c } = useTheme();
  const progress = attachment.progress ?? 0;
  return (
    <View style={styles.thumbWrap}>
      {attachment.kind === 'image' && attachment.uri ? (
        <Image source={{ uri: attachment.uri }} style={[styles.thumb, { backgroundColor: c.elevated }]} contentFit="cover" />
      ) : (
        <View style={[styles.thumb, styles.fileThumb, { backgroundColor: c.elevated }]}>
          <Text style={[type.micro, { color: c.textSecondary, fontWeight: '600' }]}>
            {attachment.kind === 'file'
              ? attachment.name.split('.').pop()?.toUpperCase().slice(0, 4)
              : t('composer.image')}
          </Text>
          <Text numberOfLines={2} style={[styles.fileName, { color: c.textTertiary }]}>
            {attachment.name}
          </Text>
        </View>
      )}
      {attachment.uploadStatus === 'reading' ? (
        <View style={[styles.progressTrack, { backgroundColor: 'rgba(0,0,0,0.25)' }]}>
          <View style={[styles.progressBar, { width: `${Math.max(0, Math.min(progress, 1)) * 100}%` }]} />
        </View>
      ) : attachment.uploadStatus === 'uploading' ? (
        <View style={[styles.uploading, { backgroundColor: 'rgba(0,0,0,0.58)' }]}>
          <ActivityIndicator size="small" color="#fff" />
          <Text style={[type.micro, { color: '#fff' }]}>{t('composer.uploading')}</Text>
        </View>
      ) : attachment.uploadStatus === 'error' ? (
        <View style={[styles.uploadError, { backgroundColor: c.danger }]}>
          <Text style={[type.micro, { color: '#fff', fontWeight: '600' }]}>{t('common.failed')}</Text>
        </View>
      ) : null}
      <Tap
        disabled={disabled}
        onPress={onRemove}
        hitSlop={8}
        style={[styles.remove, { backgroundColor: c.ink, opacity: disabled ? 0.4 : 1 }]}
        accessibilityLabel={t('composer.removeAttachment')}
      >
        <X size={11} color={c.onInk} strokeWidth={3} />
      </Tap>
    </View>
  );
}

const styles = StyleSheet.create({
  fade: { position: 'absolute', top: -20, left: 0, right: 0 },
  box: {
    marginHorizontal: 12,
    borderRadius: 24,
    borderWidth: 1,
    paddingTop: 10,
    paddingBottom: 10,
    paddingHorizontal: 12,
  },
  attachRow: { gap: 8, paddingHorizontal: 2, paddingTop: 2, paddingBottom: 8 },
  input: { maxHeight: 168, minHeight: 38, paddingHorizontal: 4, paddingTop: 2, paddingBottom: 8 },
  bar: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  roundBtn: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center' },
  modelChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 11,
    height: 34,
    borderRadius: radius.pill,
    maxWidth: 200,
  },
  send: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center' },
  thumbWrap: { paddingTop: 6, paddingRight: 6 },
  thumb: { width: 64, height: 64, borderRadius: radius.md },
  fileThumb: { padding: 7, justifyContent: 'space-between' },
  fileName: { fontSize: 9.5, lineHeight: 12 },
  progressTrack: { position: 'absolute', left: 6, right: 12, bottom: 6, height: 3, borderRadius: 2, overflow: 'hidden' },
  progressBar: { height: 3, backgroundColor: '#fff' },
  uploading: { position: 'absolute', left: 6, right: 6, top: 6, bottom: 6, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center', gap: 4 },
  uploadError: { position: 'absolute', left: 8, bottom: 8, paddingHorizontal: 6, paddingVertical: 2, borderRadius: radius.pill },
  remove: { position: 'absolute', top: 0, right: 0, width: 20, height: 20, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
});
