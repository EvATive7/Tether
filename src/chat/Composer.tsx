import { Image } from 'expo-image';
import ArrowUp from 'lucide-react-native/icons/arrow-up';
import Plus from 'lucide-react-native/icons/plus';
import Square from 'lucide-react-native/icons/square';
import X from 'lucide-react-native/icons/x';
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

import { composerConfigLabel, useActiveConfig, useApp } from '@/store/app';
import type { Attachment } from '@/types';
import { findRetryableUserMessage } from './composer-behavior';
import { radius, type, useTheme } from '@/theme';
import { haptic } from '@/ui/haptics';
import { dismissKeyboard, withKeyboardDismiss } from '@/ui/keyboard';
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
  const mode: 'send' | 'stop' | 'idle' | 'busy' = sending
    ? 'busy'
    : hasContent ? 'send' : running ? 'stop' : 'idle';

  const send = async () => {
    if (!hasContent || sendInFlight.current) return;
    sendInFlight.current = true;
    const draftText = text;
    const draftAttachments = attachments;
    const messageText = text.trim();
    dismissKeyboard();
    haptic.light();
    setSending(true);
    setText('');
    setAttachments([]);
    try {
      await onSend(messageText, draftAttachments, () => {});
    } catch (error) {
      if (error instanceof Error && error.message === 'attachment_upload_canceled') return;
      setText((current) => (current === '' ? draftText : current));
      setAttachments((current) => (current.length === 0 ? draftAttachments : current));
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
          <View style={styles.barLeft}>
            <Tap
              haptics="tap"
              onPress={withKeyboardDismiss(() => setAttachOpen(true))}
              disabled={sending}
              style={[
                styles.roundBtn,
                { borderColor: c.border, opacity: sending ? 0.45 : 1 },
              ]}
              accessibilityLabel={t('composer.addAttachment')}
            >
              <Plus size={19} color={c.text} strokeWidth={1.9} />
            </Tap>
            <Tap
              haptics="tap"
              onPress={withKeyboardDismiss(() => setModelOpen(true))}
              style={[styles.modelChip, { backgroundColor: c.elevated }]}
              accessibilityLabel={t('composer.switchModel')}
            >
              <Text
                style={[type.bodySmall, styles.modelChipText, { color: c.text }]}
                numberOfLines={1}
                ellipsizeMode="tail"
              >
                {composerConfigLabel(config) ?? t('composer.selectModel')}
              </Text>
            </Tap>
          </View>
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
    borderRadius: 26,
    borderWidth: 1,
    paddingTop: 12,
    paddingBottom: 12,
    paddingHorizontal: 14,
    shadowColor: '#000',
    shadowOpacity: 0.045,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 2 },
    elevation: 2,
  },
  attachRow: { gap: 8, paddingHorizontal: 2, paddingTop: 2, paddingBottom: 8 },
  input: { maxHeight: 168, minHeight: 40, paddingHorizontal: 4, paddingTop: 2, paddingBottom: 12 },
  bar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  barLeft: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8, minWidth: 0 },
  roundBtn: { width: 36, height: 36, borderRadius: 18, borderWidth: 1, alignItems: 'center', justifyContent: 'center', flexShrink: 0 },
  modelChip: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    height: 36,
    borderRadius: radius.pill,
    flexShrink: 1,
    maxWidth: '100%',
  },
  modelChipText: { fontWeight: '500', fontSize: 13.5, lineHeight: 18, flexShrink: 1 },
  send: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', flexShrink: 0 },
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
