import { Image } from 'expo-image';
import ArrowUp from 'lucide-react-native/icons/arrow-up';
import Plus from 'lucide-react-native/icons/plus';
import Square from 'lucide-react-native/icons/square';
import X from 'lucide-react-native/icons/x';
import { type ComponentRef, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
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
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useShallow } from 'zustand/react/shallow';

import { paseoDataRuntime } from '@/paseo/data-runtime';
import { composerConfigLabel, useActiveConfig, useApp } from '@/store/app';
import { radius, type, useTheme } from '@/theme';
import type { Attachment } from '@/types';
import { haptic } from '@/ui/haptics';
import { dismissKeyboard, withKeyboardDismiss } from '@/ui/keyboard';
import { Tap } from '@/ui/Tap';
import { toast } from '@/ui/Toast';
import { AttachSheet } from './AttachSheet';
import { CommandPanel } from './CommandPanel';
import { QueueTray } from './QueueTray';
import { findRetryableMessage, selectFailedUserMessages } from './composer-behavior';
import { ModelSheet } from './ModelSheet';
import { mergeRestoredDraft } from './queue';
import { commandDraft, filterSlashCommands, slashQuery, type SlashCommand } from './slash';

type ScopedCommands = { key: string; list: SlashCommand[] };
const NO_COMMANDS: ScopedCommands = { key: '', list: [] };

type AttachmentUpdate = (id: string, update: Partial<Attachment>) => void;
type Props = {
  /** The outgoing queue tray follows the current session ID. */
  conversationId?: string;
  running: boolean;
  onSend: (text: string, attachments: Attachment[], onAttachmentUpdate: AttachmentUpdate) => Promise<void>;
  onStop: () => void;
};

export function Composer({ conversationId, running, onSend, onStop }: Props) {
  const { t } = useTranslation();
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const { config } = useActiveConfig();
  const sendBehavior = useApp((state) => state.settings.sendBehavior);
  // Select only failed user entries so streaming tokens leave the selection shallowly equal.
  const failedMessages = useApp(
    useShallow((state) => selectFailedUserMessages(state.activeId ? state.conversations[state.activeId] : undefined)),
  );
  const inputRef = useRef<ComponentRef<typeof TextInput>>(null);
  const sendInFlight = useRef(false);
  const [text, setText] = useState('');
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [attachOpen, setAttachOpen] = useState(false);
  const [modelOpen, setModelOpen] = useState(false);
  const [sending, setSending] = useState(false);
  // Show suggestions only when input starts with / and the cursor is in the first word.
  const [cursor, setCursor] = useState(0);
  const [completion, setCompletion] = useState<number | null>(null);
  const [commands, setCommands] = useState<ScopedCommands>(NO_COMMANDS);

  // Scope commands to the host, workspace and model config of the session or draft.
  const commandHostId = useApp((state) => {
    const conversation = state.activeId ? state.conversations[state.activeId] : undefined;
    return conversation?.hostId || state.hostId;
  });
  const commandConversationId = useApp((state) => {
    const conversation = state.activeId ? state.conversations[state.activeId] : undefined;
    if (!conversation || conversation.creationKey || conversation.id.startsWith('draft-')) return '';
    return conversation.id;
  });
  const commandCwd = useApp((state) => {
    const conversation = state.activeId ? state.conversations[state.activeId] : undefined;
    const workspaceId = conversation?.workspaceId || state.workspaceByHost[conversation?.hostId || state.hostId];
    return state.workspaces.find((workspace) => workspace.id === workspaceId)?.path ?? '';
  });
  const commandKey = commandCwd
    ? [commandHostId, commandConversationId, commandCwd, config.provider, config.modelId, config.thinkingId, config.modeId].join('|')
    : '';

  useEffect(() => {
    if (!commandKey) return;
    let active = true;
    void paseoDataRuntime.listSlashCommands({
      hostId: commandHostId,
      conversationId: commandConversationId || undefined,
      cwd: commandCwd,
      config,
    })
      .then((list) => {
        if (active) setCommands({ key: commandKey, list });
      })
      // Hide the panel silently if commands are unavailable.
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [commandKey, commandHostId, commandConversationId, commandCwd, config]);

  const availableCommands = commands.key === commandKey ? commands.list : NO_COMMANDS.list;
  const query = slashQuery(text, cursor);
  const candidates = query === null ? [] : filterSlashCommands(availableCommands, query);

  const configLabel = composerConfigLabel(config);
  const addAttachments = (list: Attachment[]) => setAttachments((current) => [...current, ...list]);
  const hasContent = text.trim().length > 0 || attachments.length > 0;
  const retrying = !!findRetryableMessage(failedMessages, text.trim(), attachments);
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
    haptic.send();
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

  const placeholder = running
    ? sendBehavior === 'steer'
      ? t('composer.placeholderSteer')
      : sendBehavior === 'interrupt'
        ? t('composer.placeholderInterrupt')
        : t('composer.placeholderRunning')
    : t('composer.placeholderIdle');

  return (
    <View style={{ paddingBottom: insets.bottom + 8, backgroundColor: c.bg }}>
      {conversationId ? (
        <QueueTray
          conversationId={conversationId}
          onRestore={(queuedText, queuedAttachments) => {
            // Restore into an empty composer or append to preserve existing input.
            const merged = mergeRestoredDraft(
              { text, attachments },
              { text: queuedText, attachments: queuedAttachments },
            );
            setText(merged.text);
            setAttachments(merged.attachments);
            setCompletion(null);
          }}
        />
      ) : null}
      <View style={[styles.box, { backgroundColor: c.surface, borderColor: c.border }]}>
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

        {!sending && candidates.length > 0 ? (
          <CommandPanel
            commands={candidates}
            onPick={(command) => {
              const next = commandDraft(command.name);
              setText(next);
              setCompletion(next.length);
              setCursor(next.length);
              inputRef.current?.focus();
            }}
          />
        ) : null}

        <TextInput
          ref={inputRef}
          value={text}
          onChangeText={(value) => {
            setText(value);
            if (completion !== null) setCompletion(null);
          }}
          selection={completion === null ? undefined : { start: completion, end: completion }}
          onSelectionChange={(event) => {
            const { start, end } = event.nativeEvent.selection;
            setCursor(end);
            if (completion !== null && start === completion) setCompletion(null);
          }}
          placeholder={placeholder}
          placeholderTextColor={c.textTertiary}
          multiline
          style={[styles.input, { color: c.text }]}
          cursorColor={c.accent}
          selectionColor={c.selection}
          selectionHandleColor={c.accent}
          textAlignVertical="top"
        />

        <View style={styles.bar}>
          <View style={styles.barLeft}>
            <Tap
              onPress={withKeyboardDismiss(() => setAttachOpen(true))}
              disabled={sending}
              style={[
                styles.roundBtn,
                { backgroundColor: c.elevated, opacity: sending ? 0.45 : 1 },
              ]}
              accessibilityLabel={t('composer.addAttachment')}
            >
              <Plus size={20} color={c.text} strokeWidth={1.8} />
            </Tap>
            <Tap
              onPress={withKeyboardDismiss(() => setModelOpen(true))}
              style={[styles.modelChip, { backgroundColor: c.elevated }]}
              accessibilityLabel={t('composer.switchModel')}
            >
              <Text
                style={[styles.modelChipText, { color: c.text }]}
                numberOfLines={1}
                ellipsizeMode="tail"
              >
                {configLabel ? (
                  <>
                    {configLabel.model}
                    {configLabel.thinking ? (
                      <Text style={[styles.modelChipThinking, { color: c.textTertiary }]}>{` ${configLabel.thinking}`}</Text>
                    ) : null}
                  </>
                ) : t('composer.selectModel')}
              </Text>
            </Tap>
          </View>
          <SendButton mode={mode} retrying={retrying} onSend={() => void send()} onStop={onStop} />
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
  box: {
    marginHorizontal: 12,
    borderRadius: 28,
    borderWidth: StyleSheet.hairlineWidth,
    paddingTop: 12,
    paddingBottom: 10,
    paddingHorizontal: 10,
    boxShadow: '0px 3px 8px rgba(0, 0, 0, 0.06)',
  },
  attachRow: { gap: 8, paddingHorizontal: 2, paddingTop: 2, paddingBottom: 8 },
  input: { fontSize: 17, lineHeight: 24, maxHeight: 168, minHeight: 44, paddingHorizontal: 8, paddingTop: 6, paddingBottom: 14 },
  bar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  barLeft: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8, minWidth: 0 },
  roundBtn: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', flexShrink: 0 },
  modelChip: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    height: 36,
    borderRadius: radius.pill,
    flexShrink: 1,
    maxWidth: '100%',
  },
  modelChipText: { fontWeight: '400', fontSize: 15, lineHeight: 20, flexShrink: 1 },
  /** Display reasoning effort smaller and lighter than the model name. */
  modelChipThinking: { fontSize: 13, fontWeight: '400' },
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
