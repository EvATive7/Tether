import { Image } from 'expo-image';
import { ArrowUp, ChevronDown, Plus, Square, X } from 'lucide-react-native';
import { type ComponentRef, useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';
import { ScrollView } from 'react-native-gesture-handler';
import Animated, {
  FadeIn,
  FadeOut,
  interpolateColor,
  LinearTransition,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';

import { configLabel, useActiveConfig } from '@/store/app';
import type { Attachment } from '@/types';
import { radius, type, useTheme } from '@/theme';
import { haptic } from '@/ui/haptics';
import { Tap } from '@/ui/Tap';
import { AttachSheet } from './AttachSheet';
import { ModelSheet } from './ModelSheet';

type Props = {
  running: boolean;
  onSend: (text: string, attachments: Attachment[]) => void;
  onStop: () => void;
  prefill?: { text: string; n: number };
};

export function Composer({ running, onSend, onStop, prefill }: Props) {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const { config } = useActiveConfig();
  const inputRef = useRef<ComponentRef<typeof TextInput>>(null);
  const [text, setText] = useState('');
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [attachOpen, setAttachOpen] = useState(false);
  const [modelOpen, setModelOpen] = useState(false);

  // 点了建议词：在渲染期同步填入输入框
  const [seenPrefill, setSeenPrefill] = useState(prefill);
  if (prefill !== seenPrefill) {
    setSeenPrefill(prefill);
    if (prefill) setText(prefill.text);
  }
  useEffect(() => {
    if (prefill) inputRef.current?.focus();
  }, [prefill]);

  // 模拟上传到电脑（对应 file.upload.request）
  const addAttachments = (list: Attachment[]) => {
    setAttachments((prev) => [...prev, ...list.map((a) => ({ ...a, progress: 0 }))]);
    for (const a of list) {
      const total = 500 + Math.random() * 900;
      const t0 = Date.now();
      const h = setInterval(() => {
        const p = Math.min(1, (Date.now() - t0) / total);
        setAttachments((prev) => prev.map((x) => (x.id === a.id ? { ...x, progress: p } : x)));
        if (p >= 1) clearInterval(h);
      }, 50);
    }
  };

  const uploading = attachments.some((a) => (a.progress ?? 1) < 1);
  const hasContent = text.trim().length > 0 || attachments.length > 0;
  const canSend = hasContent && !uploading;
  // 有内容时永远是发送键（上传中暂时置灰）；只有运行中且输入为空才变成停止键
  const mode = hasContent ? (canSend ? 'send' : 'idle') : running ? 'stop' : 'idle';

  const send = () => {
    if (!canSend) return;
    haptic.light();
    onSend(text.trim(), attachments.map(({ progress, ...a }) => a));
    setText('');
    setAttachments([]);
  };

  return (
    <View style={{ paddingBottom: insets.bottom + 8, backgroundColor: c.bg }}>
      {/* 上方渐隐，让滚动内容柔和地没入输入框 */}
      <Svg pointerEvents="none" style={styles.fade} width="100%" height={24}>
        <Defs>
          <LinearGradient id="fade" x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor={c.bg} stopOpacity={0} />
            <Stop offset="1" stopColor={c.bg} stopOpacity={1} />
          </LinearGradient>
        </Defs>
        <Rect width="100%" height="24" fill="url(#fade)" />
      </Svg>

      <Animated.View
        layout={LinearTransition.springify().damping(24).stiffness(260)}
        style={[styles.box, { backgroundColor: c.surface, borderColor: c.border }]}
      >
        {attachments.length > 0 ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.attachRow} keyboardShouldPersistTaps="handled">
            {attachments.map((a) => (
              <Animated.View key={a.id} entering={FadeIn.duration(180)} exiting={FadeOut.duration(140)}>
                <AttachmentThumb a={a} onRemove={() => setAttachments((p) => p.filter((x) => x.id !== a.id))} />
              </Animated.View>
            ))}
          </ScrollView>
        ) : null}

        <TextInput
          ref={inputRef}
          value={text}
          onChangeText={setText}
          placeholder={running ? '补充或排队下一条…' : '给 agent 发消息'}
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
            onPress={() => setAttachOpen(true)}
            style={[styles.roundBtn, { borderColor: c.border }]}
            accessibilityLabel="添加附件"
          >
            <Plus size={20} color={c.text} strokeWidth={1.9} />
          </Tap>
          <Tap haptics="tap" onPress={() => setModelOpen(true)} style={styles.modelChip} accessibilityLabel="切换模型">
            <Text style={[type.bodySmall, { color: c.textSecondary, fontWeight: '600' }]} numberOfLines={1}>
              {configLabel(config)}
            </Text>
            <ChevronDown size={15} color={c.textTertiary} />
          </Tap>
          <View style={{ flex: 1 }} />
          <SendButton mode={mode} onSend={send} onStop={() => { haptic.medium(); onStop(); }} />
        </View>
      </Animated.View>

      <AttachSheet visible={attachOpen} onClose={() => setAttachOpen(false)} onPicked={addAttachments} />
      <ModelSheet visible={modelOpen} onClose={() => setModelOpen(false)} />
    </View>
  );
}

function SendButton({ mode, onSend, onStop }: { mode: 'send' | 'stop' | 'idle'; onSend: () => void; onStop: () => void }) {
  const { c } = useTheme();
  const active = useSharedValue(mode === 'idle' ? 0 : 1);
  useEffect(() => {
    active.set(withSpring(mode === 'idle' ? 0 : 1, { damping: 18, stiffness: 300 }));
  }, [mode, active]);
  const st = useAnimatedStyle(() => ({
    backgroundColor: interpolateColor(active.get(), [0, 1], [c.elevated, c.ink]),
    transform: [{ scale: 0.92 + active.get() * 0.08 }],
  }));
  const iconColor = mode === 'idle' ? c.textTertiary : c.onInk;
  return (
    <Tap
      disabled={mode === 'idle'}
      onPress={mode === 'stop' ? onStop : onSend}
      scale={0.9}
      accessibilityLabel={mode === 'stop' ? '停止' : '发送'}
    >
      <Animated.View style={[styles.send, st]}>
        {mode === 'stop' ? (
          <Animated.View key="stop" entering={FadeIn.duration(120)}>
            <Square size={13} color={iconColor} fill={iconColor} />
          </Animated.View>
        ) : (
          <Animated.View key="send" entering={FadeIn.duration(120)}>
            <ArrowUp size={19} color={iconColor} strokeWidth={2.4} />
          </Animated.View>
        )}
      </Animated.View>
    </Tap>
  );
}

function AttachmentThumb({ a, onRemove }: { a: Attachment; onRemove: () => void }) {
  const { c } = useTheme();
  const p = a.progress ?? 1;
  return (
    <View style={styles.thumbWrap}>
      {a.kind === 'image' ? (
        <Image source={{ uri: a.uri }} style={[styles.thumb, { backgroundColor: c.elevated }]} contentFit="cover" />
      ) : (
        <View style={[styles.thumb, styles.fileThumb, { backgroundColor: c.elevated }]}>
          <Text style={[type.micro, { color: c.textSecondary, fontWeight: '600' }]}>
            {a.name.split('.').pop()?.toUpperCase().slice(0, 4)}
          </Text>
          <Text numberOfLines={2} style={[styles.fileName, { color: c.textTertiary }]}>
            {a.name}
          </Text>
        </View>
      )}
      {p < 1 ? (
        <View style={[styles.progressTrack, { backgroundColor: 'rgba(0,0,0,0.25)' }]}>
          <View style={[styles.progressBar, { width: `${p * 100}%` }]} />
        </View>
      ) : null}
      <Tap onPress={onRemove} hitSlop={8} style={[styles.remove, { backgroundColor: c.ink }]} accessibilityLabel="移除附件">
        <X size={11} color={c.onInk} strokeWidth={3} />
      </Tap>
    </View>
  );
}

const styles = StyleSheet.create({
  fade: { position: 'absolute', top: -24, left: 0, right: 0 },
  box: {
    marginHorizontal: 10,
    borderRadius: 26,
    borderWidth: StyleSheet.hairlineWidth,
    paddingTop: 6,
    paddingBottom: 8,
    paddingHorizontal: 8,
    elevation: 2,
    shadowColor: '#000',
    shadowOpacity: 0.06,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 2 },
  },
  attachRow: { gap: 8, paddingHorizontal: 6, paddingTop: 6, paddingBottom: 4 },
  input: { maxHeight: 168, minHeight: 40, paddingHorizontal: 10, paddingTop: 8, paddingBottom: 6 },
  bar: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 2 },
  roundBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modelChip: { flexDirection: 'row', alignItems: 'center', gap: 3, paddingHorizontal: 8, height: 36, maxWidth: 200 },
  send: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  thumbWrap: { paddingTop: 6, paddingRight: 6 },
  thumb: { width: 64, height: 64, borderRadius: radius.md },
  fileThumb: { padding: 7, justifyContent: 'space-between' },
  fileName: { fontSize: 9.5, lineHeight: 12 },
  progressTrack: { position: 'absolute', left: 6, right: 12, bottom: 6, height: 3, borderRadius: 2, overflow: 'hidden' },
  progressBar: { height: 3, backgroundColor: '#fff' },
  remove: {
    position: 'absolute',
    top: 0,
    right: 0,
    width: 20,
    height: 20,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
