import * as Clipboard from 'expo-clipboard';
import { Image } from 'expo-image';
import { router } from 'expo-router';
import Check from 'lucide-react-native/icons/check';
import ChevronRight from 'lucide-react-native/icons/chevron-right';
import Copy from 'lucide-react-native/icons/copy';
import RotateCw from 'lucide-react-native/icons/rotate-cw';
import TriangleAlert from 'lucide-react-native/icons/triangle-alert';
import FilePen from 'lucide-react-native/icons/file-pen';
import FileText from 'lucide-react-native/icons/file-text';
import Globe from 'lucide-react-native/icons/globe';
import ImageOffIcon from 'lucide-react-native/icons/image-off';
import ListTodo from 'lucide-react-native/icons/list-todo';
import ListTree from 'lucide-react-native/icons/list-tree';
import Search from 'lucide-react-native/icons/search';
import ShieldAlert from 'lucide-react-native/icons/shield-alert';
import SquareTerminal from 'lucide-react-native/icons/square-terminal';
import TextSelect from 'lucide-react-native/icons/text-select';
import Wrench from 'lucide-react-native/icons/wrench';
import { useRecyclingState } from '@shopify/flash-list';
import { type ReactNode, useEffect, useLayoutEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { useStore } from 'zustand';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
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

import { activeLocale, renderLocalized, renderSection } from '@/i18n';
import { paseoDataRuntime } from '@/paseo/data-runtime';
import { linkedSubagent } from '@/paseo/subagents';
import type { TFunction } from 'i18next';
import type { TranslationKey } from '@/i18n/keys';
import type { AssistantItem, Attachment, PermissionAction, PermissionDecision, PermissionItem, ThinkingItem, TimelineItem, ToolItem, ToolKind, ToolSection, TurnEndItem, UserItem } from '@/types';
import { font, radius, type, useTheme } from '@/theme';
import { haptic } from '@/ui/haptics';
import { dismissKeyboard, withKeyboardDismiss } from '@/ui/keyboard';
import { isDeviceLocalUri } from './local-image-uri';
import { Tap } from '@/ui/Tap';
import { toast } from '@/ui/Toast';
import { DiffStats, DiffView } from './DiffView';
import { Markdown } from './Markdown';
import { QuestionRow, isQuestionPermission } from './QuestionCard';
import { compactionLabel } from './compaction';
import { openLink } from './LinkSheet';
import { openSelectText } from './select-text';
import { processParts } from './timeline';
import { toolPath } from './tool-path';
import { useCellAction } from './use-cell-action';

/** Fade and lift new rows into place. Render history without animation overhead. */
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

// User messages

export function UserRow({ item, conversationId }: { item: UserItem; conversationId?: string }) {
  const { t } = useTranslation();
  const { c } = useTheme();
  const images = item.attachments?.filter((a) => a.kind === 'image') ?? [];
  const files = item.attachments?.filter((a) => a.kind === 'file') ?? [];
  const sending = item.sendStatus === 'sending';
  const showImageRowSpinner = sending && !item.text && files.length === 0 && images.length > 0
    && images.every((img) => img.uploadStatus === 'uploaded');
  return (
    <View style={styles.userWrap}>
      {images.length > 0 && (
        <View style={styles.attachStatusRow}>
          {showImageRowSpinner ? <ActivityIndicator size="small" color={c.textTertiary} /> : null}
          <ImageGrid images={images} sending={sending} conversationId={conversationId} />
        </View>
      )}
      {files.map((f) => {
        const fileUploading = sending && (f.uploadStatus === 'pending' || f.uploadStatus === 'reading' || f.uploadStatus === 'uploading' || !item.text);
        return (
          <View key={f.id} style={styles.attachStatusRow}>
            {fileUploading ? <ActivityIndicator size="small" color={c.textTertiary} /> : null}
            <FileChip file={f} />
          </View>
        );
      })}
      {item.text ? (
        <>
          <View style={styles.bubbleRow}>
            {sending ? <ActivityIndicator size="small" color={c.textTertiary} /> : null}
            <View style={[styles.bubble, { backgroundColor: c.bubble }]}>
              <Text selectable selectionColor={c.selection} style={[type.body, { color: c.text }]}>
                {item.text}
              </Text>
            </View>
          </View>
          <View style={styles.userActions}>
            {item.queued ? (
              <Text style={[type.micro, { color: c.textTertiary }]}>{t('chat.queue')}</Text>
            ) : null}
            <CopyAction id={item.id} text={item.text} label={t('chat.copyMessage')} />
            {conversationId ? (
              <SelectTextAction
                label={t('chat.selectText')}
                onPress={() => openSelectText(conversationId, [item.id])}
              />
            ) : null}
          </View>
        </>
      ) : item.queued ? (
        <Text style={[type.micro, { color: c.textTertiary, marginTop: 4 }]}>{t('chat.queue')}</Text>
      ) : null}
      {item.sendStatus === 'failed' ? (
        <View style={styles.userActions}>
          <Text style={[type.micro, { color: c.danger }]}>{t('chat.sendFailed')}</Text>
        </View>
      ) : null}
    </View>
  );
}

function ImageGrid({ images, sending, conversationId }: { images: Attachment[]; sending: boolean; conversationId?: string }) {
  const { c } = useTheme();
  const single = images.length === 1;
  return (
    <View style={[styles.imageGrid, { maxWidth: single ? 220 : 236 }]}>
      {images.map((img) => {
        const ratio = img.width && img.height ? img.width / img.height : 1;
        const w = single ? Math.min(220, 220 * Math.min(ratio, 1.6)) : 114;
        const h = single ? w / ratio : 114;
        const frame = { width: w, height: Math.min(h, 300), borderRadius: radius.lg, backgroundColor: c.elevated } as const;
        const uploading = sending && (img.uploadStatus === 'pending' || img.uploadStatus === 'reading' || img.uploadStatus === 'uploading');
        return isDeviceLocalUri(img.uri) ? (
          <Tap
            key={img.id}
            scale={0.96}
            disabled={uploading}
            onPress={withKeyboardDismiss(() => router.push({ pathname: '/viewer', params: { uri: img.uri } }))}
            style={styles.imageTile}
          >
            <LocalImage uri={img.uri} style={frame} />
            {uploading ? (
              <View style={[StyleSheet.absoluteFill, styles.imageUploadingOverlay, { borderRadius: frame.borderRadius }]}>
                <ActivityIndicator size="small" color="#fff" />
              </View>
            ) : null}
          </Tap>
        ) : (
          <RemoteImageTile key={img.id} img={img} conversationId={conversationId} frame={frame} />
        );
      })}
    </View>
  );
}

function RemoteImageTile({
  img,
  conversationId,
  frame,
}: {
  img: Attachment;
  conversationId?: string;
  frame: { width: number; height: number; borderRadius: number; backgroundColor: string };
}) {
  const { t } = useTranslation();
  const { c } = useTheme();
  const canFetch = !!(conversationId && img.uploaded?.path);
  // Notify FlashList of loading height changes and reset state per image on cell reuse.
  const [state, setState] = useRecyclingState<'loading' | 'unavailable'>(canFetch ? 'loading' : 'unavailable', [img.id]);
  const [attempt, setAttempt] = useRecyclingState(0, [img.id]);

  useEffect(() => {
    if (!canFetch || !conversationId) {
      return;
    }
    let active = true;
    void paseoDataRuntime.ensureImageUri(conversationId, img).then((uri) => {
      if (active && !uri) setState('unavailable');
    });
    return () => {
      active = false;
    };
  }, [canFetch, conversationId, img, attempt, setState]);

  if (state === 'loading' && canFetch) {
    return (
      <View style={[styles.remoteImage, frame]}>
        <ActivityIndicator size="small" color={c.textTertiary} />
      </View>
    );
  }
  return (
    <Tap
      scale={0.97}
      disabled={!canFetch}
      onPress={() => {
        if (!canFetch) return;
        setState('loading');
        setAttempt((n) => n + 1);
      }}
      style={[styles.remoteImage, frame]}
    >
      <ImageOffIcon size={18} color={c.textTertiary} />
      <Text style={[type.micro, { color: c.textTertiary, textAlign: 'center', paddingHorizontal: 8 }]}>
        {t('chat.imageRemoteOnly')}
      </Text>
    </Tap>
  );
}

function LocalImage({ uri, style }: { uri: string; style: { width: number; height: number; borderRadius: number; backgroundColor: string } }) {
  const [failed, setFailed] = useRecyclingState(false, [uri]);
  const { t } = useTranslation();
  const { c } = useTheme();
  if (failed) {
    return (
      <View style={[styles.remoteImage, style]}>
        <ImageOffIcon size={18} color={c.textTertiary} />
        <Text style={[type.micro, { color: c.textTertiary }]}>{t('chat.imageMissing')}</Text>
      </View>
    );
  }
  return <Image source={{ uri }} style={style} contentFit="cover" transition={180} recyclingKey={uri} onError={() => setFailed(true)} />;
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
  n < 1024
    ? `${formatNumber(n, 0)} B`
    : n < 1024 * 1024
      ? `${formatNumber(n / 1024, 0)} KB`
      : `${formatNumber(n / 1024 / 1024, 1)} MB`;

/** Format file sizes using locale-specific number separators. */
function formatNumber(value: number, maximumFractionDigits: number) {
  return new Intl.NumberFormat(activeLocale(), { maximumFractionDigits }).format(value);
}

// Assistant text

export function TextRow({ text, streaming, streamKey }: { text: string; streaming?: boolean; streamKey?: string }) {
  return (
    <View style={styles.assistant}>
      <Markdown text={text} streaming={streaming} streamKey={streamKey} />
    </View>
  );
}

// Reasoning

// Expansion changes height. useRecyclingState tells FlashList to remeasure
// and resets recycled cells to prevent gaps or stale expansion state.
export function ThinkingRow({ item }: { item: ThinkingItem }) {
  const { t } = useTranslation();
  const { c } = useTheme();
  const [open, setOpen] = useRecyclingState(false, [item.id]);
  const label = item.done
    ? t('chat.thinkingDone', { count: Math.max(1, Math.round((item.durationMs ?? 0) / 1000)) })
    : t('chat.thinkingActive');
  return (
    <View style={styles.block}>
      <Tap scale={1} onPress={() => item.done && setOpen((v) => !v)} style={styles.metaLine}>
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

// Tool call groups

const toolIcon: Record<ToolKind, typeof FileText> = {
  read: FileText,
  edit: FilePen,
  shell: SquareTerminal,
  search: Search,
  web: Globe,
  todo: ListTodo,
  other: Wrench,
};

const toolSummaryKeys: Record<ToolKind, TranslationKey> = {
  read: 'tool.summary.read',
  edit: 'tool.summary.edit',
  shell: 'tool.summary.shell',
  search: 'tool.summary.search',
  web: 'tool.summary.web',
  todo: 'tool.summary.todo',
  other: 'tool.summary.other',
};

function summarize(items: ToolItem[], t: TFunction) {
  const counts = new Map<ToolKind, number>();
  for (const item of items) counts.set(item.tool, (counts.get(item.tool) ?? 0) + 1);
  const parts = [...counts].map(([kind, count]) => (kind === 'todo'
    ? t(toolSummaryKeys.todo)
    : t(toolSummaryKeys[kind] as 'tool.summary.read', { count })));
  return parts.join(t('tool.summary.separator'));
}

// Intermediate steps in a turn

/** Summarize reasoning, tools and intermediate replies, falling back to a generic title. */
function summarizeProcess(items: readonly TimelineItem[], t: TFunction): string {
  const tools = items.filter((item): item is ToolItem => item.kind === 'tool');
  const thinking = items.filter((item) => item.kind === 'thinking').length;
  const messages = items.filter((item) => item.kind === 'assistant').length;
  const parts = [
    ...(thinking ? [t('chat.processThinking', { count: thinking })] : []),
    ...(tools.length ? [summarize(tools, t)] : []),
    ...(messages ? [t('chat.processMessages', { count: messages })] : []),
  ];
  const failed = tools.some((tool) => tool.status === 'error');
  return (parts.length ? parts.join(t('tool.summary.separator')) : t('chat.processTitle'))
    + (failed ? t('tool.summary.failedSuffix') : '');
}

/** Show the active tool or reasoning step while running, otherwise use the summary. */
function currentStep(items: readonly TimelineItem[], t: TFunction): string {
  const last = items[items.length - 1];
  if (last?.kind === 'tool' && last.status === 'running') return renderLocalized(t, last.title);
  if (last?.kind === 'thinking' && !last.done) return t('chat.thinkingActive');
  return summarizeProcess(items, t);
}

/**
 * Collapse reasoning, tool calls, intermediate replies and resolved approvals before the final answer.
 * Expand in original order and keep consecutive tool calls grouped.
 */
export function ProcessRow({ items, running, conversationId }: { items: TimelineItem[]; running: boolean; conversationId?: string }) {
  const { t } = useTranslation();
  const { c } = useTheme();
  const [open, setOpen] = useRecyclingState(false, [items[0]?.id]);
  return (
    <View style={styles.block}>
      <Tap scale={1} onPress={() => setOpen((v) => !v)} style={styles.metaLine}>
        <ListTree size={15} color={c.textTertiary} strokeWidth={2} />
        {running ? (
          <Shimmer text={currentStep(items, t)} />
        ) : (
          <Text numberOfLines={1} style={[type.bodySmall, { color: c.textSecondary, flexShrink: 1 }]}>
            {summarizeProcess(items, t)}
          </Text>
        )}
        <Chevron open={open} color={c.textTertiary} />
      </Tap>
      {open ? (
        <Animated.View entering={FadeIn.duration(180)} style={[styles.processBody, { borderLeftColor: c.border }]}>
          {processParts(items).map((part) => {
            if (part.type === 'tools') return <ToolsRow key={part.key} items={part.items} conversationId={conversationId} />;
            const item = part.item;
            switch (item.kind) {
              case 'thinking':
                return <ThinkingRow key={part.key} item={item} />;
              case 'assistant':
                return <TextRow key={part.key} text={item.text} streaming={item.streaming} streamKey={item.id} />;
              case 'permission':
                if (!conversationId) return null;
                return isQuestionPermission(item)
                  ? <QuestionRow key={part.key} item={item} conversationId={conversationId} />
                  : <PermissionRow key={part.key} item={item} conversationId={conversationId} />;
            }
          })}
        </Animated.View>
      ) : null}
    </View>
  );
}

export function ToolsRow({ items, conversationId }: { items: ToolItem[]; conversationId?: string }) {
  const { t } = useTranslation();
  const { c } = useTheme();
  const [open, setOpen] = useRecyclingState(false, [items[0]?.id]);
  const running = items.find((t) => t.status === 'running');
  const failed = items.some((t) => t.status === 'error');
  const Icon = toolIcon[(running ?? items[items.length - 1]).tool];
  return (
    <View style={styles.block}>
      <Tap scale={1} onPress={() => setOpen((v) => !v)} style={styles.metaLine}>
        <Icon size={15} color={c.textTertiary} strokeWidth={2} />
        {running ? (
          <Shimmer text={renderLocalized(t, running.title)} />
        ) : (
          <Text numberOfLines={1} style={[type.bodySmall, { color: c.textSecondary, flexShrink: 1 }]}>
            {summarize(items, t)}
            {failed ? t('tool.summary.failedSuffix') : ''}
          </Text>
        )}
        <Chevron open={open} color={c.textTertiary} />
      </Tap>
      {open ? (
        <Animated.View entering={FadeIn.duration(180)} style={[styles.toolList, { borderLeftColor: c.border }]}>
          {items.map((item) => (
            <ToolDetail key={item.id} tool={item} conversationId={conversationId} />
          ))}
        </Animated.View>
      ) : null}
    </View>
  );
}

function ToolDetail({ tool, conversationId }: { tool: ToolItem; conversationId?: string }) {
  const subagentId = useStore(paseoDataRuntime.subagents.store, (s) =>
    conversationId && s.parentId === conversationId ? linkedSubagent(tool, s.tools)?.id : undefined);
  const openSubagent = subagentId && conversationId ? withKeyboardDismiss(() => {
    router.push({ pathname: '/subagent', params: { parentId: conversationId, id: subagentId } });
  }) : undefined;
  const { t } = useTranslation();
  const { c } = useTheme();
  const [open, setOpen] = useRecyclingState(false, [tool.id]);
  const Icon = toolIcon[tool.tool];
  const hasBody = !!tool.diff || !!tool.input || !!tool.output;
  const path = toolPath(tool);
  return (
    <View>
      <Tap scale={1} onPress={openSubagent ?? (() => setOpen((v) => !v))} style={styles.toolLine}>
        <Icon size={14} color={c.textTertiary} />
        <Text
          numberOfLines={1}
          onPress={path ? () => openLink(path) : undefined}
          accessibilityLabel={path ? t('chat.openFile', { path }) : undefined}
          style={[type.caption, styles.toolTitle, { color: path || openSubagent ? c.accent : c.textSecondary }]}
        >
          {renderLocalized(t, tool.title)}
        </Text>
        {openSubagent && hasBody ? (
          <Tap hitSlop={8} onPress={() => setOpen((v) => !v)} accessibilityLabel={t('subagents.details')}>
            <Chevron open={open} color={c.textTertiary} />
          </Tap>
        ) : null}
        {tool.diff ? <DiffStats diff={tool.diff} /> : null}
        {tool.status === 'running' ? <Dot color={c.accent} /> : null}
        {tool.status === 'canceled' ? <Text style={[type.micro, { color: c.textTertiary }]}>{t('chat.turnCanceled')}</Text> : null}
        {tool.status === 'error' ? <Text style={[type.micro, { color: c.danger }]}>{t('common.failed')}</Text> : null}
      </Tap>
      {open && hasBody ? (
        <Animated.View entering={FadeIn.duration(160)} style={[styles.toolIO, { backgroundColor: c.codeBg, borderColor: c.border }]}>
          {tool.diff ? <DiffView diff={tool.diff} /> : null}
          {tool.input ? <ToolSections sections={tool.input} color={c.text} /> : null}
          {tool.output ? <ToolSections sections={tool.output} color={c.textSecondary} style={styles.toolOutput} /> : null}
          {tool.truncated ? (
            <Text style={[type.micro, { color: c.textTertiary, marginTop: 6 }]}>{t('tool.truncated')}</Text>
          ) : null}
        </Animated.View>
      ) : null}
    </View>
  );
}

/** Render each section as a paragraph with an optional localized label before raw content. */
function ToolSections({ sections, color, style }: { sections: ToolSection[]; color: string; style?: object }) {
  const { t } = useTranslation();
  return (
    <View style={[styles.toolSections, style]}>
      {sections.map((section, index) => {
        const rendered = renderSection(t, section);
        if (!rendered.value) return null;
        return (
          <View key={index}>
            {rendered.label ? (
              <Text style={[type.micro, { color, opacity: 0.7 }]}>{rendered.label}</Text>
            ) : null}
            <Text style={[type.code, { color, fontFamily: font.mono }]} selectable>
              {rendered.value}
            </Text>
          </View>
        );
      })}
    </View>
  );
}

// Permission requests

type PermissionButton = {
  key: string;
  label: string;
  filled: boolean;
  danger: boolean;
  decision: PermissionDecision;
};

/** Render protocol actions when present and fall back to allow and deny. */
function permissionButtons(item: PermissionItem, t: TFunction): PermissionButton[] {
  const actions = item.actions;
  if (actions?.length) {
    return actions.map((action: PermissionAction) => ({
      key: action.id,
      label: action.label,
      filled: action.variant ? action.variant === 'primary' : action.behavior === 'allow',
      danger: action.variant === 'danger',
      decision: { behavior: action.behavior, actionId: action.id },
    }));
  }
  return [
    { key: 'deny', label: t('chat.permissionDeny'), filled: false, danger: false, decision: { behavior: 'deny' } },
    { key: 'allow', label: t('chat.permissionAllow'), filled: true, danger: false, decision: { behavior: 'allow' } },
  ];
}

export function PermissionRow({ item, conversationId }: { item: PermissionItem; conversationId: string }) {
  const { t } = useTranslation();
  const { c } = useTheme();
  // Track submission by action key because a boolean only distinguishes allow and deny.
  const { active: submitting, run } = useCellAction(item.id, conversationId);
  const respond = (key: string, decision: PermissionDecision) => run(key, () => {
    dismissKeyboard();
    return paseoDataRuntime.respondToPermission(conversationId, item.id.replace('permission:', ''), decision);
  }, () => toast(t('chat.permissionFailed')));

  if (item.status !== 'pending') {
    const allowed = item.status === 'allowed';
    return (
      <View style={[styles.metaLine, styles.block]}>
        <ShieldAlert size={15} color={c.textTertiary} />
        <Text numberOfLines={1} style={[type.bodySmall, { color: c.textTertiary, flexShrink: 1 }]}>
          {item.status === 'resolved' ? renderLocalized(t, item.title)
            : `${allowed ? t('chat.permissionAllowed') : t('chat.permissionDenied')} · ${renderLocalized(t, item.title)}`}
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
        <Text style={[type.title, { color: c.text, fontWeight: '600', flex: 1 }]}>
          {t('chat.permissionNeeded', { title: renderLocalized(t, item.title) })}
        </Text>
      </View>
      <View style={[styles.permDetail, { backgroundColor: c.codeBg }]}>
        <Text selectable style={[type.code, { color: c.text, fontFamily: font.mono }]}>
          {item.detail}
        </Text>
      </View>
      <View style={styles.permActions}>
        {permissionButtons(item, t).map((button) => {
          const background = button.danger ? c.danger : button.filled ? c.ink : undefined;
          const border = button.danger ? c.danger : button.filled ? c.ink : c.borderStrong;
          return (
            <Tap
              key={button.key}
              haptics={button.decision.behavior === 'allow' ? 'confirm' : 'reject'}
              disabled={submitting !== null}
              onPress={() => void respond(button.key, button.decision)}
              style={[styles.permBtn, {
                backgroundColor: background,
                borderColor: border,
                opacity: submitting !== null && submitting !== button.key ? 0.5 : 1,
              }]}
            >
              <Text style={[type.bodySmall, { color: button.danger || button.filled ? c.onInk : c.text, fontWeight: '600' }]}>
                {submitting === button.key ? t('common.submitting') : button.label}
              </Text>
            </Tap>
          );
        })}
      </View>
    </Animated.View>
  );
}

// Turn endings and message actions

function CopyAction({ id, text, label }: { id: string; text: string; label: string }) {
  const { t } = useTranslation();
  const { c } = useTheme();
  const { active: copied, run } = useCellAction(id);
  return (
    <Tap
      hitSlop={10}
      onPress={() => void run('copy', () => Clipboard.setStringAsync(text), () => toast(t('common.copyFailed')), () => {
        haptic.confirm();
        toast(t('common.copied'));
      })}
      style={styles.iconBtn}
      accessibilityLabel={label}
    >
      {copied ? <Check size={15} color={c.success} /> : <Copy size={15} color={c.textTertiary} />}
    </Tap>
  );
}

/** Explicit text selection remains available when long press conflicts with gestures. */
function SelectTextAction({ label, onPress }: { label: string; onPress: () => void }) {
  const { c } = useTheme();
  return (
    <Tap hitSlop={10} onPress={onPress} style={styles.iconBtn} accessibilityLabel={label}>
      <TextSelect size={15} color={c.textTertiary} />
    </Tap>
  );
}

export function EndRow({
  item,
  copyText,
  conversationId,
  selectIds,
}: {
  item: TurnEndItem;
  copyText: string;
  conversationId?: string;
  selectIds?: readonly string[];
}) {
  const { t } = useTranslation();
  const { c } = useTheme();
  return (
    <View style={styles.endRow}>
      {copyText ? <CopyAction id={item.id} text={copyText} label={t('chat.copyReply')} /> : null}
      {selectIds?.length ? (
        <SelectTextAction label={t('chat.selectText')} onPress={() => openSelectText(conversationId, selectIds)} />
      ) : null}
      {item.status === 'canceled' ? <Text style={[type.caption, { color: c.textTertiary }]}>{t('chat.turnCanceled')}</Text> : null}
      {item.status === 'failed' ? <Text style={[type.caption, { color: c.danger }]}>{t('chat.turnFailed')}</Text> : null}
    </View>
  );
}

// Context compaction

/** Match the official compaction label with a centered divider that pulses while active. */
export function CompactionRow({ item }: { item: ToolItem }) {
  const { t } = useTranslation();
  const { c } = useTheme();
  const label = compactionLabel(item);
  const text = label.params ? t(label.key, label.params) : t(label.key);
  return (
    <View style={styles.compaction}>
      <View style={[styles.compactionLine, { backgroundColor: c.border }]} />
      {item.status === 'running' ? (
        <Shimmer text={text} />
      ) : (
        <Text numberOfLines={2} style={[type.micro, styles.compactionText, { color: c.textTertiary }]}>{text}</Text>
      )}
      <View style={[styles.compactionLine, { backgroundColor: c.border }]} />
    </View>
  );
}

// Error card

const ERROR_PREVIEW_LINES = 6;

/**
 * Show selectable error text for failed turns or timeline errors. Collapse long text by default.
 * Allow copying or resending the user message, honoring queue settings during a run.
 */
export function ErrorRow({
  item,
  conversationId,
  user,
}: {
  item: AssistantItem;
  conversationId?: string;
  user?: UserItem;
}) {
  const { t } = useTranslation();
  const { c } = useTheme();
  const [expanded, setExpanded] = useRecyclingState(false, [item.id]);
  // Reset submission state by item.id when FlashList recycles the row.
  const { active, run } = useCellAction(item.id, conversationId);
  const retrying = active !== null;
  const message = item.text || t('chat.errorUnknown');
  return (
    <View style={[styles.errorCard, { borderColor: c.danger, backgroundColor: c.surface }]}>
      <View style={styles.errorHead}>
        <TriangleAlert size={15} color={c.danger} />
        <Text style={[type.bodySmall, { color: c.danger, fontWeight: '600', flex: 1 }]}>{t('chat.errorTitle')}</Text>
      </View>
      <Text
        selectable
        numberOfLines={expanded ? undefined : ERROR_PREVIEW_LINES}
        selectionColor={c.selection}
        style={[type.bodySmall, { color: c.text, fontFamily: font.mono }]}
      >
        {message}
      </Text>
      <View style={styles.errorActions}>
        <Tap onPress={() => setExpanded((value) => !value)} style={styles.errorBtn}>
          <Text style={[type.caption, { color: c.textSecondary, fontWeight: '600' }]}>
            {expanded ? t('chat.errorCollapse') : t('chat.errorExpand')}
          </Text>
        </Tap>
        <CopyAction id={item.id} text={message} label={t('common.copy')} />
        {user && conversationId ? (
          <Tap
            haptics="send"
            disabled={retrying}
            onPress={() => void run('retry', () => paseoDataRuntime.send(conversationId, user.text, user.attachments ?? []),
              () => toast(t('composer.sendFailed')))}
            style={[styles.errorBtn, styles.errorRetry, { backgroundColor: c.ink, opacity: retrying ? 0.6 : 1 }]}
          >
            <RotateCw size={13} color={c.onInk} />
            <Text style={[type.caption, { color: c.onInk, fontWeight: '600' }]}>{t('common.retry')}</Text>
          </Tap>
        ) : null}
      </View>
    </View>
  );
}

// Working indicator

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

// Widgets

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

/** Gently pulse text while work is in progress. */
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
  attachStatusRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 8 },
  bubbleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 8, maxWidth: '100%' },
  imageTile: { position: 'relative' },
  imageUploadingOverlay: { backgroundColor: 'rgba(0,0,0,0.42)', alignItems: 'center', justifyContent: 'center' },
  remoteImage: { alignItems: 'center', justifyContent: 'center', gap: 6 },
  bubble: { borderRadius: 20, paddingHorizontal: 15, paddingVertical: 9, maxWidth: '86%', flexShrink: 1 },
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
  processBody: { marginTop: 2, marginLeft: 7, paddingLeft: 12, borderLeftWidth: 2 },
  toolLine: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 6 },
  toolTitle: { flex: 1 },
  toolIO: { borderRadius: radius.sm, borderWidth: StyleSheet.hairlineWidth, padding: 10, marginBottom: 6 },
  toolSections: { gap: 6 },
  toolOutput: { marginTop: 6 },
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
  compaction: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 12 },
  compactionLine: { flex: 1, height: StyleSheet.hairlineWidth },
  compactionText: { flexShrink: 1, textAlign: 'center' },
  errorCard: {
    marginTop: 12,
    borderRadius: radius.lg,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 12,
    gap: 8,
  },
  errorHead: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  errorActions: { flexDirection: 'row', alignItems: 'center', gap: 10, justifyContent: 'flex-end' },
  errorBtn: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingVertical: 6, paddingHorizontal: 10 },
  errorRetry: { borderRadius: radius.pill, paddingHorizontal: 14 },
  iconBtn: { padding: 4 },
  working: { flexDirection: 'row', gap: 6, paddingVertical: 8 },
  dot: { width: 7, height: 7, borderRadius: 4 },
});
