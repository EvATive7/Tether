import * as Clipboard from 'expo-clipboard';
import { Image } from 'expo-image';
import { router } from 'expo-router';
import {
  Check,
  ChevronRight,
  Copy,
  FilePen,
  FileText,
  Globe,
  ImageOff as ImageOffIcon,
  ListTodo,
  Search,
  ShieldAlert,
  SquareTerminal,
  Wrench,
} from 'lucide-react-native';
import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Animated, {
  cancelAnimation,
  Easing,
  FadeIn,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';

import { paseoDataRuntime } from '@/paseo/data-runtime';
import type { Attachment, PermissionItem, ThinkingItem, ToolItem, ToolKind, TurnEndItem, UserItem } from '@/types';
import { font, radius, type, useTheme } from '@/theme';
import { haptic } from '@/ui/haptics';
import { dismissKeyboard, withKeyboardDismiss } from '@/ui/keyboard';
import { isDeviceLocalUri } from './local-image-uri';
import { Tap } from '@/ui/Tap';
import { toast } from '@/ui/Toast';
import { Markdown } from './Markdown';

/** 新出现的行淡入上浮；历史行直接零开销渲染。 */
export function Appear({ fresh, children }: { fresh: boolean; children: ReactNode }) {
  return fresh ? <AppearFade>{children}</AppearFade> : children;
}

function AppearFade({ children }: { children: ReactNode }) {
  const o = useSharedValue(0);
  useLayoutEffect(() => {
    o.set(0);
    o.set(withTiming(1, { duration: 180, easing: Easing.out(Easing.cubic) }));
    return () => cancelAnimation(o);
  }, [o]);
  const st = useAnimatedStyle(() => ({ opacity: o.get(), transform: [{ translateY: (1 - o.get()) * 6 }] }));
  return <Animated.View style={st}>{children}</Animated.View>;
}

// ── 用户消息 ────────────────────────────────────────────────

export function UserRow({ item }: { item: UserItem }) {
  const { c } = useTheme();
  const images = item.attachments?.filter((a) => a.kind === 'image') ?? [];
  const files = item.attachments?.filter((a) => a.kind === 'file') ?? [];
  return (
    <View style={styles.userWrap}>
      {images.length > 0 && <ImageGrid images={images} />}
      {files.map((f) => (
        <FileChip key={f.id} file={f} />
      ))}
      {item.text ? (
        <>
          <View style={[styles.bubble, { backgroundColor: c.bubble }]}>
            <Text selectable selectionColor={c.selection} style={[type.body, { color: c.text }]}>
              {item.text}
            </Text>
          </View>
          <View style={styles.userActions}>
            {item.queued ? (
              <Text style={[type.micro, { color: c.textTertiary }]}>排队中 · 当前回合结束后发送</Text>
            ) : null}
            <CopyAction text={item.text} label="复制消息" />
          </View>
        </>
      ) : item.queued ? (
        <Text style={[type.micro, { color: c.textTertiary, marginTop: 4 }]}>排队中 · 当前回合结束后发送</Text>
      ) : null}
      {item.sendStatus === 'failed' ? (
        <View style={styles.userActions}>
          <Text style={[type.micro, { color: c.danger }]}>发送失败 · 输入区可重试</Text>
        </View>
      ) : item.sendStatus === 'sending' ? (
        <Text style={[type.micro, { color: c.textTertiary }]}>发送中…</Text>
      ) : null}
    </View>
  );
}

function ImageGrid({ images }: { images: Attachment[] }) {
  const { c } = useTheme();
  const single = images.length === 1;
  return (
    <View style={[styles.imageGrid, { maxWidth: single ? 220 : 236 }]}>
      {images.map((img) => {
        const ratio = img.width && img.height ? img.width / img.height : 1;
        const w = single ? Math.min(220, 220 * Math.min(ratio, 1.6)) : 114;
        const h = single ? w / ratio : 114;
        const frame = { width: w, height: Math.min(h, 300), borderRadius: radius.lg, backgroundColor: c.elevated } as const;
        return isDeviceLocalUri(img.uri) ? (
          <Tap key={img.id} scale={0.96} onPress={withKeyboardDismiss(() => router.push({ pathname: '/viewer', params: { uri: img.uri } }))}>
            <LocalImage uri={img.uri} style={frame} />
          </Tap>
        ) : (
          <View key={img.id} style={[styles.remoteImage, frame]}>
            <ImageOffIcon size={18} color={c.textTertiary} />
            <Text style={[type.micro, { color: c.textTertiary }]}>仅保留在电脑</Text>
          </View>
        );
      })}
    </View>
  );
}

function LocalImage({ uri, style }: { uri: string; style: { width: number; height: number; borderRadius: number; backgroundColor: string } }) {
  const [failed, setFailed] = useState(false);
  const { c } = useTheme();
  if (failed) {
    return (
      <View style={[styles.remoteImage, style]}>
        <ImageOffIcon size={18} color={c.textTertiary} />
        <Text style={[type.micro, { color: c.textTertiary }]}>本地图片不可用</Text>
      </View>
    );
  }
  return <Image source={{ uri }} style={style} contentFit="cover" transition={180} onError={() => setFailed(true)} />;
}

export function FileChip({ file }: { file: Attachment }) {
  const { c } = useTheme();
  const ext = file.name.split('.').pop()?.toUpperCase().slice(0, 4) ?? 'FILE';
  return (
    <View style={[styles.fileChip, { backgroundColor: c.surface, borderColor: c.border }]}>
      <View style={[styles.fileIcon, { backgroundColor: c.elevated }]}>
        <Text style={[styles.fileExt, { color: c.textSecondary, fontWeight: '600' }]}>{ext}</Text>
      </View>
      <View style={{ flexShrink: 1 }}>
        <Text numberOfLines={1} style={[type.bodySmall, { color: c.text }]}>
          {file.name}
        </Text>
        <Text style={[type.micro, { color: c.textTertiary }]}>{formatSize(file.size)}</Text>
      </View>
    </View>
  );
}

export const formatSize = (n: number) =>
  n < 1024 ? `${n} B` : n < 1024 * 1024 ? `${(n / 1024).toFixed(0)} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`;

// ── 助手文本 ────────────────────────────────────────────────

export function TextRow({ text }: { text: string }) {
  return (
    <View style={styles.assistant}>
      <Markdown text={text} />
    </View>
  );
}

// ── 思考 ────────────────────────────────────────────────────

export function ThinkingRow({ item }: { item: ThinkingItem }) {
  const { c } = useTheme();
  const [open, setOpen] = useState(false);
  const label = item.done ? `思考了 ${Math.max(1, Math.round((item.durationMs ?? 0) / 1000))} 秒` : '思考中';
  return (
    <View style={styles.block}>
      <Tap scale={1} onPress={() => item.done && setOpen((v) => !v)} haptics={item.done ? 'tap' : false} style={styles.metaLine}>
        {item.done ? (
          <Text style={[type.bodySmall, { color: c.textSecondary }]}>{label}</Text>
        ) : (
          <Shimmer text={label} />
        )}
        {item.done ? <Chevron open={open} color={c.textTertiary} /> : null}
      </Tap>
      {!item.done && item.text ? (
        <Text numberOfLines={2} style={[type.bodySmall, styles.thinkPreview, { color: c.textTertiary, borderLeftColor: c.border }]}>
          {item.text}
        </Text>
      ) : null}
      {open ? (
        <Animated.View entering={FadeIn.duration(180)} style={[styles.thinkBody, { borderLeftColor: c.border }]}>
          <Text style={[type.bodySmall, { color: c.textSecondary }]}>{item.text}</Text>
        </Animated.View>
      ) : null}
    </View>
  );
}

// ── 工具调用组 ──────────────────────────────────────────────

const toolIcon: Record<ToolKind, typeof FileText> = {
  read: FileText,
  edit: FilePen,
  shell: SquareTerminal,
  search: Search,
  web: Globe,
  todo: ListTodo,
  other: Wrench,
};

const toolVerb: Record<ToolKind, (n: number) => string> = {
  read: (n) => `读取 ${n} 个文件`,
  edit: (n) => `编辑 ${n} 个文件`,
  shell: (n) => `运行 ${n} 条命令`,
  search: (n) => `搜索 ${n} 次`,
  web: (n) => `联网查询 ${n} 次`,
  todo: () => '更新待办',
  other: (n) => `调用 ${n} 个工具`,
};

function summarize(items: ToolItem[]) {
  const counts = new Map<ToolKind, number>();
  for (const t of items) counts.set(t.tool, (counts.get(t.tool) ?? 0) + 1);
  return [...counts].map(([k, n]) => toolVerb[k](n)).join('，');
}

export function ToolsRow({ items }: { items: ToolItem[] }) {
  const { c } = useTheme();
  const [open, setOpen] = useState(false);
  const running = items.find((t) => t.status === 'running');
  const failed = items.some((t) => t.status === 'error');
  const Icon = toolIcon[(running ?? items[items.length - 1]).tool];
  return (
    <View style={styles.block}>
      <Tap scale={1} onPress={() => setOpen((v) => !v)} haptics="tap" style={styles.metaLine}>
        <Icon size={15} color={c.textTertiary} strokeWidth={2} />
        {running ? (
          <Shimmer text={running.title} />
        ) : (
          <Text numberOfLines={1} style={[type.bodySmall, { color: c.textSecondary, flexShrink: 1 }]}>
            {summarize(items)}
            {failed ? '（失败）' : ''}
          </Text>
        )}
        <Chevron open={open} color={c.textTertiary} />
      </Tap>
      {open ? (
        <Animated.View entering={FadeIn.duration(180)} style={[styles.toolList, { borderLeftColor: c.border }]}>
          {items.map((t) => (
            <ToolDetail key={t.id} tool={t} />
          ))}
        </Animated.View>
      ) : null}
    </View>
  );
}

function ToolDetail({ tool }: { tool: ToolItem }) {
  const { c } = useTheme();
  const [open, setOpen] = useState(false);
  const Icon = toolIcon[tool.tool];
  return (
    <View>
      <Tap scale={1} onPress={() => setOpen((v) => !v)} style={styles.toolLine}>
        <Icon size={14} color={c.textTertiary} />
        <Text numberOfLines={1} style={[type.caption, { color: c.textSecondary, flex: 1 }]}>
          {tool.title}
        </Text>
        {tool.status === 'running' ? <Dot color={c.accent} /> : null}
        {tool.status === 'error' ? <Text style={[type.micro, { color: c.danger }]}>失败</Text> : null}
      </Tap>
      {open && (tool.input || tool.output) ? (
        <Animated.View entering={FadeIn.duration(160)} style={[styles.toolIO, { backgroundColor: c.codeBg, borderColor: c.border }]}>
          {tool.input ? (
            <Text style={[type.code, { color: c.text, fontFamily: font.mono }]} selectable>
              {tool.input}
            </Text>
          ) : null}
          {tool.output ? (
            <Text style={[type.code, { color: c.textSecondary, fontFamily: font.mono, marginTop: 6 }]} selectable>
              {tool.output}
            </Text>
          ) : null}
          {tool.truncated ? (
            <Text style={[type.micro, { color: c.textTertiary, marginTop: 6 }]}>内容过大，已截断保存</Text>
          ) : null}
        </Animated.View>
      ) : null}
    </View>
  );
}

// ── 权限请求 ────────────────────────────────────────────────

export function PermissionRow({ item, conversationId }: { item: PermissionItem; conversationId: string }) {
  const { c } = useTheme();
  const [submitting, setSubmitting] = useState<boolean | null>(null);
  const submittingRef = useRef(false);
  const respond = async (allowed: boolean) => {
    if (submittingRef.current) return;
    submittingRef.current = true;
    dismissKeyboard();
    setSubmitting(allowed);
    try {
      await paseoDataRuntime.respondToPermission(conversationId, item.id.replace('permission:', ''), allowed);
    } catch {
      toast('审批提交失败，请重试');
    } finally {
      submittingRef.current = false;
      setSubmitting(null);
    }
  };
  // 只在请求刚出现时提醒；打开对话或滚回来重新挂载时不再震动
  useEffect(() => {
    if (item.status === 'pending' && Date.now() - item.createdAt < 3000) haptic.warn();
  }, [item.status, item.createdAt]);

  if (item.status !== 'pending') {
    const allowed = item.status === 'allowed';
    return (
      <View style={[styles.metaLine, styles.block]}>
        <ShieldAlert size={15} color={c.textTertiary} />
        <Text numberOfLines={1} style={[type.bodySmall, { color: c.textTertiary, flexShrink: 1 }]}>
          {allowed ? '已允许' : '已拒绝'} · {item.title}
        </Text>
      </View>
    );
  }
  return (
    <Animated.View entering={FadeIn.duration(220)} style={[styles.perm, { backgroundColor: c.surface, borderColor: c.borderStrong }]}>
      <View style={styles.permHead}>
        <View style={[styles.permIcon, { backgroundColor: c.warnSoft }]}>
          <ShieldAlert size={16} color={c.warn} />
        </View>
        <Text style={[type.title, { color: c.text, fontWeight: '600', flex: 1 }]}>需要你的允许：{item.title}</Text>
      </View>
      <View style={[styles.permDetail, { backgroundColor: c.codeBg }]}>
        <Text selectable style={[type.code, { color: c.text, fontFamily: font.mono }]}>
          {item.detail}
        </Text>
      </View>
      <View style={styles.permActions}>
        <Tap
          haptics="light"
          disabled={submitting !== null}
          onPress={() => void respond(false)}
          style={[styles.permBtn, { borderColor: c.borderStrong, opacity: submitting !== null && submitting !== false ? 0.5 : 1 }]}
        >
          <Text style={[type.bodySmall, { color: c.text, fontWeight: '600' }]}>{submitting === false ? '提交中…' : '拒绝'}</Text>
        </Tap>
        <Tap
          haptics="light"
          disabled={submitting !== null}
          onPress={() => void respond(true)}
          style={[styles.permBtn, { backgroundColor: c.ink, borderColor: c.ink, opacity: submitting !== null && submitting !== true ? 0.5 : 1 }]}
        >
          <Text style={[type.bodySmall, { color: c.onInk, fontWeight: '600' }]}>{submitting === true ? '提交中…' : '允许'}</Text>
        </Tap>
      </View>
    </Animated.View>
  );
}

// ── 回合结尾与消息操作 ──────────────────────────────────────

function CopyAction({ text, label }: { text: string; label: string }) {
  const { c } = useTheme();
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );
  return (
    <Tap
      hitSlop={10}
      onPress={async () => {
        try {
          await Clipboard.setStringAsync(text);
          haptic.light();
          setCopied(true);
          toast('已复制');
          if (timer.current) clearTimeout(timer.current);
          timer.current = setTimeout(() => setCopied(false), 1400);
        } catch {
          toast('复制失败，请重试');
        }
      }}
      style={styles.iconBtn}
      accessibilityLabel={label}
    >
      {copied ? <Check size={15} color={c.success} /> : <Copy size={15} color={c.textTertiary} />}
    </Tap>
  );
}

export function EndRow({ item, copyText }: { item: TurnEndItem; copyText: string }) {
  const { c } = useTheme();
  return (
    <View style={styles.endRow}>
      {copyText ? <CopyAction text={copyText} label="复制回复" /> : null}
      {item.status === 'canceled' ? <Text style={[type.caption, { color: c.textTertiary }]}>已中断</Text> : null}
      {item.status === 'failed' ? <Text style={[type.caption, { color: c.danger }]}>出错了</Text> : null}
    </View>
  );
}

// ── 工作中指示 ──────────────────────────────────────────────

export function WorkingRow() {
  const { c } = useTheme();
  return (
    <View style={[styles.block, styles.working]}>
      <Dot color={c.accent} />
      <Dot color={c.accent} delay={160} />
      <Dot color={c.accent} delay={320} />
    </View>
  );
}

// ── 小部件 ──────────────────────────────────────────────────

export function Dot({ color, delay = 0, active = true }: { color: string; delay?: number; active?: boolean }) {
  const o = useSharedValue(active ? 0.3 : 0.75);
  useEffect(() => {
    if (!active) {
      cancelAnimation(o);
      o.set(0.75);
      return;
    }
    o.set(0.3);
    o.set(
      withDelay(
        delay,
        withRepeat(withSequence(withTiming(1, { duration: 420 }), withTiming(0.3, { duration: 420 })), -1),
      ),
    );
    return () => cancelAnimation(o);
  }, [o, delay, active]);
  const st = useAnimatedStyle(() => ({ opacity: o.get(), transform: [{ scale: 0.8 + o.get() * 0.25 }] }));
  return <Animated.View style={[styles.dot, { backgroundColor: color }, st]} />;
}

/** 进行中的文字：柔和地呼吸闪烁。 */
export function Shimmer({ text }: { text: string }) {
  const { c } = useTheme();
  const o = useSharedValue(1);
  useEffect(() => {
    o.set(withRepeat(withSequence(withTiming(0.45, { duration: 700 }), withTiming(1, { duration: 700 })), -1));
    return () => cancelAnimation(o);
  }, [o]);
  const st = useAnimatedStyle(() => ({ opacity: o.get() }));
  return (
    <Animated.Text numberOfLines={1} style={[type.bodySmall, { color: c.textSecondary, flexShrink: 1 }, st]}>
      {text}…
    </Animated.Text>
  );
}

function Chevron({ open, color }: { open: boolean; color: string }) {
  const r = useSharedValue(open ? 90 : 0);
  useEffect(() => {
    r.set(withTiming(open ? 90 : 0, { duration: 180 }));
  }, [open, r]);
  const st = useAnimatedStyle(() => ({ transform: [{ rotate: `${r.get()}deg` }] }));
  return (
    <Animated.View style={st}>
      <ChevronRight size={15} color={color} />
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  userWrap: { alignItems: 'flex-end', gap: 6, marginTop: 20, marginBottom: 4 },
  userActions: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingRight: 2 },
  remoteImage: { alignItems: 'center', justifyContent: 'center', gap: 6 },
  bubble: { borderRadius: 20, paddingHorizontal: 15, paddingVertical: 9, maxWidth: '86%' },
  imageGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, justifyContent: 'flex-end' },
  fileChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.lg,
    paddingVertical: 8,
    paddingLeft: 8,
    paddingRight: 14,
    maxWidth: 260,
  },
  fileIcon: { width: 34, height: 34, borderRadius: 9, alignItems: 'center', justifyContent: 'center' },
  fileExt: { fontSize: 9.5, letterSpacing: 0.3 },
  assistant: { marginTop: 10 },
  block: { marginTop: 12 },
  metaLine: { flexDirection: 'row', alignItems: 'center', gap: 7, alignSelf: 'flex-start', paddingVertical: 2 },
  thinkPreview: { marginTop: 6, paddingLeft: 12, borderLeftWidth: 2 },
  thinkBody: { marginTop: 8, paddingLeft: 12, borderLeftWidth: 2 },
  toolList: { marginTop: 8, marginLeft: 7, paddingLeft: 12, borderLeftWidth: 2, gap: 2 },
  toolLine: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 6 },
  toolIO: { borderRadius: radius.sm, borderWidth: StyleSheet.hairlineWidth, padding: 10, marginBottom: 6 },
  perm: { marginTop: 14, borderRadius: radius.lg, borderWidth: 1, padding: 14, gap: 12 },
  permHead: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  permIcon: { width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  permDetail: { borderRadius: radius.sm, paddingHorizontal: 12, paddingVertical: 10 },
  permActions: { flexDirection: 'row', gap: 10 },
  permBtn: {
    flex: 1,
    height: 44,
    borderRadius: radius.pill,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  endRow: { flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 10, marginLeft: -4, minHeight: 28 },
  iconBtn: { padding: 4 },
  working: { flexDirection: 'row', gap: 6, paddingVertical: 8 },
  dot: { width: 7, height: 7, borderRadius: 4 },
});
