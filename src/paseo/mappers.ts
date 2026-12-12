import type {
  PaseoAgent,
  PaseoWorkspace,
} from '@getpaseo/client';
import type {
  AgentPermissionRequest,
  AgentTimelineItem,
  ProviderSnapshotEntry,
  ToolCallDetail,
  ToolCallTimelineItem,
} from '@getpaseo/protocol/agent-types';

import { getParentAgentIdFromLabels } from '@getpaseo/protocol/agent-labels';
import {
  AGENT_PROVIDER_DEFINITIONS,
  DEV_AGENT_PROVIDER_DEFINITIONS,
  getModeVisuals,
} from '@getpaseo/protocol/provider-manifest';

import type { AgentConfig, AgentUsage, Attachment, Conversation, DiffSummary, Host, LocalizedText, Option, PermissionAction, PermissionItem, PermissionQuestion, PermissionRequestKind, Provider, SeqRange, TimelineItem, ToolItem, ToolSection, UserItem, Workspace } from '@/types';
import { diffLines, parseNumberedDiff, parseUnifiedDiff, writeDiff } from '../chat/diff';

export function mapWorkspace(hostId: string, workspace: PaseoWorkspace): Workspace {
  return {
    id: workspace.id,
    hostId,
    name: workspace.name,
    path: workspace.workspaceDirectory ?? workspace.projectRootPath,
  };
}

export function mapHost(
  serverId: string,
  displayName: string,
  relay: string,
  online: boolean,
  path?: string,
): Host {
  return {
    id: serverId,
    name: displayName,
    platform: platformForPath(path),
    online,
    relay,
  };
}

const ALL_PROVIDER_DEFINITIONS = [
  ...AGENT_PROVIDER_DEFINITIONS,
  ...DEV_AGENT_PROVIDER_DEFINITIONS,
];

export function mapProviders(snapshot: { entries: readonly ProviderSnapshotEntry[] }): Provider[] {
  return snapshot.entries
    .filter((entry) => entry.enabled !== false && entry.status !== 'unavailable')
    .map((entry) => {
      const selectableModels = (entry.models ?? []).filter((model) => model.isSelectable !== false);
      const models = selectableModels.map((model) => ({
        id: model.id,
        name: model.label,
        ...(model.description ? { description: model.description } : {}),
      }));
      const thinking = uniqueOptions(
        selectableModels.flatMap((model) => model.thinkingOptions ?? []).map((option) => ({
          id: option.id,
          name: option.label,
          ...(option.description ? { description: option.description } : {}),
        })),
      );
      const modes = (entry.modes ?? []).map((mode) => {
        const fallback = getModeVisuals(entry.provider, mode.id, ALL_PROVIDER_DEFINITIONS);
        const icon = mode.icon ?? fallback?.icon;
        const colorTier = mode.colorTier ?? fallback?.colorTier;
        return {
          id: mode.id,
          name: mode.label,
          ...(mode.description ? { description: mode.description } : {}),
          ...(icon ? { icon } : {}),
          ...(colorTier ? { colorTier } : {}),
        };
      });
      const thinkingByModel = Object.fromEntries(
        selectableModels.map((model) => [model.id, (model.thinkingOptions ?? []).map((option) => ({
          id: option.id,
          name: option.label,
          ...(option.description ? { description: option.description } : {}),
        }))]),
      );
      const defaultThinkingByModel = Object.fromEntries(
        selectableModels.flatMap((model) => {
          const defaultId = model.defaultThinkingOptionId
            ?? model.thinkingOptions?.find((option) => option.isDefault)?.id;
          return defaultId ? [[model.id, defaultId] as const] : [];
        }),
      );
      return {
        id: entry.provider,
        name: entry.label ?? entry.provider,
        models,
        thinking,
        modes,
        ...(entry.defaultModeId !== undefined ? { defaultModeId: entry.defaultModeId } : {}),
        ...(Object.keys(defaultThinkingByModel).length > 0 ? { defaultThinkingByModel } : {}),
        ...(Object.keys(thinkingByModel).length > 0 ? { thinkingByModel } : {}),
      };
    })
    .filter((provider) => provider.models.length > 0);
}

export function isVisibleAgent(agent: PaseoAgent, workspaceId: string): boolean {
  if (agent.workspaceId !== workspaceId || agent.archivedAt || agent.background || agent.internal) {
    return false;
  }
  return getParentAgentIdFromLabels(agent.labels) === null;
}

export function mapAgentConversation(
  hostId: string,
  workspaceId: string,
  agent: PaseoAgent,
  provider: Provider | undefined,
  items: TimelineItem[] = [],
): Conversation {
  const config = mapAgentConfig(agent, provider);
  const updatedAt = Date.parse(agent.updatedAt) || Date.now();
  const nextItems = mergePendingPermissions(items, agent.pendingPermissions, updatedAt);
  const agentError = mapAgentError(agent);
  return {
    id: agent.id,
    hostId,
    workspaceId,
    title: agent.title?.trim() || '',
    config,
    updatedAt,
    status: agent.pendingPermissions.length > 0 ? 'permission' : agent.status === 'running' ? 'running' : 'idle',
    items: nextItems,
    ...(agent.lastUsage ? { usage: mapAgentUsage(agent.lastUsage) } : {}),
    ...(agentError ? { agentError } : {}),
  };
}

/** 无 pendingPermissions 变动时直接复用原 items 数组引用，避免目录 snapshot 触发时间线无意义重绘。 */
function mergePendingPermissions(
  items: TimelineItem[],
  pendingPermissions: readonly AgentPermissionRequest[],
  fallbackCreatedAt: number,
): TimelineItem[] {
  if (pendingPermissions.length === 0) return items;
  const pendingIds = new Set(pendingPermissions.map((request) => `permission:${request.id}`));
  const permissionItems = pendingPermissions.map((request) => {
    const previous = items.find((item) => item.id === `permission:${request.id}`);
    return previous?.kind === 'permission'
      ? mergeStableItem(previous, mapPermissionItem(request, previous.createdAt))
      : mapPermissionItem(request, fallbackCreatedAt);
  });
  const withoutPendingDuplicates = items.filter(
    (item) => item.kind !== 'permission' || !pendingIds.has(item.id),
  );
  const next = [...withoutPendingDuplicates, ...permissionItems];
  if (next.length === items.length && next.every((item, idx) => item === items[idx])) return items;
  return next;
}

/** agent 的错误态：status 为 error 或 provider 不可用时给出原始错误文本。 */
export function mapAgentError(agent: PaseoAgent): { message?: string; providerUnavailable?: boolean } | undefined {
  if (agent.status !== 'error' && agent.providerUnavailable !== true) return undefined;
  return {
    ...(agent.lastError ? { message: agent.lastError } : {}),
    ...(agent.providerUnavailable ? { providerUnavailable: true } : {}),
  };
}

/** 协议用量 → 本地镜像；只保留出现过的字段（缺失的字段界面上不显示）。 */
export function mapAgentUsage(usage: {
  inputTokens?: number;
  cachedInputTokens?: number;
  outputTokens?: number;
  totalCostUsd?: number;
  contextWindowMaxTokens?: number;
  contextWindowUsedTokens?: number;
}): AgentUsage {
  return {
    ...(typeof usage.inputTokens === 'number' ? { inputTokens: usage.inputTokens } : {}),
    ...(typeof usage.cachedInputTokens === 'number' ? { cachedInputTokens: usage.cachedInputTokens } : {}),
    ...(typeof usage.outputTokens === 'number' ? { outputTokens: usage.outputTokens } : {}),
    ...(typeof usage.totalCostUsd === 'number' ? { totalCostUsd: usage.totalCostUsd } : {}),
    ...(typeof usage.contextWindowMaxTokens === 'number' ? { contextWindowMaxTokens: usage.contextWindowMaxTokens } : {}),
    ...(typeof usage.contextWindowUsedTokens === 'number' ? { contextWindowUsedTokens: usage.contextWindowUsedTokens } : {}),
  };
}

export function mapPermissionItem(request: AgentPermissionRequest, createdAt = Date.now()): TimelineItem {
  const questions = request.kind === 'question' ? mapQuestions(request.input) : undefined;
  const actions = mapPermissionActions(request.actions);
  // dismissLabel 是问题级的字段（协议里没有顶层版本）：取第一个带它的。
  const dismissLabel = questions?.find((question) => question.dismissLabel)?.dismissLabel;
  return {
    kind: 'permission',
    id: `permission:${request.id}`,
    createdAt,
    title: { text: request.title ?? request.name },
    tool: toolKind(request.kind),
    detail: permissionDetail(request),
    status: 'pending',
    requestKind: isRequestKind(request.kind) ? request.kind : 'other',
    ...(questions?.length ? { questions } : {}),
    ...(actions?.length ? { actions } : {}),
    ...(dismissLabel ? { dismissLabel } : {}),
  };
}

const PERMISSION_REQUEST_KINDS: readonly PermissionRequestKind[] = ['tool', 'plan', 'question', 'mode', 'other'];

function isRequestKind(value: unknown): value is PermissionRequestKind {
  return typeof value === 'string' && PERMISSION_REQUEST_KINDS.includes(value as PermissionRequestKind);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function nonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

/**
 * ask_user 的问题列表。字段不合法的问题直接跳过；一个合法问题都解析不出来时返回 undefined，
 * 让调用方回退成普通权限框。
 */
function mapQuestions(input: unknown): PermissionQuestion[] | undefined {
  if (!isRecord(input) || !Array.isArray(input.questions)) return undefined;
  const questions = input.questions.flatMap((raw): PermissionQuestion[] => {
    if (!isRecord(raw)) return [];
    const question = nonEmptyString(raw.question) ? raw.question : undefined;
    const header = nonEmptyString(raw.header) ? raw.header : undefined;
    if (!question || !header) return [];
    const options = Array.isArray(raw.options)
      ? raw.options.flatMap((option) => {
        if (!isRecord(option) || !nonEmptyString(option.label)) return [];
        return [{ label: option.label, ...(nonEmptyString(option.description) ? { description: option.description } : {}) }];
      })
      : [];
    return [{
      question,
      header,
      options,
      multiSelect: raw.multiSelect === true,
      allowOther: raw.allowOther === true,
      ...(nonEmptyString(raw.placeholder) ? { placeholder: raw.placeholder } : {}),
      allowEmpty: raw.allowEmpty === true,
      ...(nonEmptyString(raw.dismissLabel) ? { dismissLabel: raw.dismissLabel } : {}),
    }];
  });
  return questions.length ? questions : undefined;
}

function mapPermissionActions(actions: AgentPermissionRequest['actions']): PermissionAction[] | undefined {
  if (!Array.isArray(actions)) return undefined;
  const mapped = actions.flatMap((action): PermissionAction[] => {
    if (!action || !nonEmptyString(action.id) || !nonEmptyString(action.label)) return [];
    if (action.behavior !== 'allow' && action.behavior !== 'deny') return [];
    const variant = action.variant;
    return [{
      id: action.id,
      label: action.label,
      behavior: action.behavior,
      ...(variant === 'primary' || variant === 'secondary' || variant === 'danger' ? { variant } : {}),
    }];
  });
  return mapped.length ? mapped : undefined;
}

export function mapTimelineItem(
  item: AgentTimelineItem,
  timestamp: string,
  epoch: string,
  seq: number,
  options: { live?: boolean; seqEnd?: number; turnId?: string } = {},
): TimelineItem | null {
  const createdAt = Date.parse(timestamp) || Date.now();
  const id = timelineItemId(item, epoch, seq);
  const seqRange: SeqRange = { epoch, start: seq, end: options.seqEnd ?? seq };
  const turnId = options.turnId ? { turnId: options.turnId } : {};
  switch (item.type) {
    case 'user_message':
      return {
        kind: 'user',
        id,
        createdAt,
        seqRange,
        text: item.text,
        ...(item.messageId ? { messageId: item.messageId } : {}),
        ...(item.clientMessageId ? { clientMessageId: item.clientMessageId } : {}),
        ...(item.images ? {
          attachments: item.images.map((image) => ({
            id: image.id,
            kind: 'image' as const,
            name: image.fileName,
            mimeType: image.mimeType,
            size: image.size,
            uploadStatus: 'uploaded' as const,
            progress: 1,
            uploaded: {
              id: image.id,
              fileName: image.fileName,
              mimeType: image.mimeType,
              size: image.size,
              path: image.path,
            },
          })),
        } : {}),
      };
    case 'assistant_message':
      // 直播分片与 projected 行同 id（messageId 优先），靠 mergeStableItem 的追加/替换区分。
      return {
        kind: 'assistant',
        id,
        createdAt,
        seqRange,
        text: item.text,
        ...(item.messageId ? { messageId: item.messageId } : {}),
        ...turnId,
        ...(options.live ? { streaming: true } : {}),
      };
    case 'reasoning':
      return { kind: 'thinking', id, createdAt, seqRange, text: item.text, done: !options.live, ...turnId };
    case 'tool_call':
      return mapToolCall(item, id, createdAt, seqRange);
    case 'error':
      // timeline 里的 error 条目：错误卡片，不算最终回答。
      return { kind: 'assistant', id, createdAt, seqRange, text: item.message, error: true };
    case 'notification':
      return { kind: 'assistant', id, createdAt, seqRange, text: item.message };
    case 'compaction':
      // 上下文压缩复用 tool 条目（tool: 'other'），标题走翻译 key，不污染数据层。
      return {
        kind: 'tool',
        id,
        createdAt,
        seqRange,
        tool: 'other',
        compaction: true,
        ...(item.trigger ? { compactionTrigger: item.trigger } : {}),
        ...(typeof item.preTokens === 'number' ? { compactionPreTokens: item.preTokens } : {}),
        title: key(item.status === 'loading' ? 'tool.title.compacting' : 'tool.title.compacted'),
        status: item.status === 'loading' ? 'running' : 'done',
      };
    default:
      return null;
  }
}

export type MergeOptions = {
  /**
   * 直播流分片（agent_stream 的 timeline 事件）：assistant 追加同一 message 的文本，
   * reasoning 追加到当前未完成的 thinking 条目。projected 页（tail/after/before）保持替换语义。
   */
  live?: boolean;
};

export function mergeTimelineItems(
  current: TimelineItem[],
  incoming: TimelineItem[],
  direction: 'tail' | 'before' | 'after' = 'after',
  options: MergeOptions = {},
): TimelineItem[] {
  if (incoming.length === 0) return current;
  const result = [...current];
  const index = buildIdentityIndex(result);
  const coverage = buildCoverageIndex(result);
  const prepended: TimelineItem[] = [];
  const ordered = direction === 'before' ? [...incoming].reverse() : incoming;

  for (let next of ordered) {
    // compaction 的 loading / completed 是两条不同 seq 的行：completed 到来时接管还在跑的那一行。
    next = adoptOpenCompaction(result, next);
    const at = findIdentity(index, next) ?? findCoverageMatch(coverage, result, next);
    if (at !== undefined) {
      const merged = mergeStableItem(result[at]!, next, options);
      if (merged !== result[at]) {
        result[at] = merged;
        indexItem(index, merged, at);
        indexCoverage(coverage, merged, at);
      }
      continue;
    }
    if (options.live) {
      const target = liveAppendTarget(result, next, prepended.length > 0);
      if (target === -2) continue; // 纯空白分片且没有可追加目标
      if (target >= 0) {
        const appended = appendChunk(result[target]!, next);
        result[target] = appended;
        indexItem(index, appended, target);
        indexCoverage(coverage, appended, target);
        clearStreamingBefore(result, target);
        continue;
      }
    }
    if (direction === 'before') {
      prepended.push(next);
      continue;
    }
    // 直播里新来的非 assistant 条目会把上一条 streaming assistant 收尾。
    if (options.live && next.kind !== 'assistant') clearStreamingBefore(result, result.length);
    // reasoning 分片只会追加到末尾那条 thinking：任何新条目落下后，前面的思考都不会再增长。
    if (options.live) finishThinkingBefore(result, result.length, next.createdAt);
    const at2 = result.length;
    result.push(next);
    indexItem(index, next, at2);
    indexCoverage(coverage, next, at2);
  }

  return prepended.length ? [...prepended.reverse(), ...result] : result;
}

/**
 * 直播分片的目标条目，按官方 reducer（`A`/`b`/`E`）的规则：
 * 末尾是同类条目直接追加；给了 messageId 时跳过尾部乐观用户消息再找同一 message；
 * 未给 messageId 时「用户消息 + 它前面是 assistant」也追加到那条。
 * 返回 -1 表示新建条目，-2 表示丢弃（纯空白且无目标）。
 */
function liveAppendTarget(items: TimelineItem[], next: TimelineItem, deferred: boolean): number {
  if (deferred) return -1;
  const last = items.length - 1;
  if (next.kind === 'assistant') {
    const previous = items[last];
    if (previous?.kind === 'assistant' && (next.messageId === undefined || previous.messageId === next.messageId)) return last;
    if (next.messageId !== undefined) {
      let at = last;
      while (items[at]?.kind === 'user') at -= 1;
      const candidate = items[at];
      return at < last && candidate?.kind === 'assistant' && candidate.messageId === next.messageId
        ? at
        : (hasStreamContent(next) ? -1 : -2);
    }
    if (previous?.kind === 'user' && items[last - 1]?.kind === 'assistant') return last - 1;
    return hasStreamContent(next) ? -1 : -2;
  }
  if (next.kind === 'thinking') {
    const previous = items[last];
    if (previous?.kind === 'thinking' && previous.turnId === next.turnId) return last;
    return hasStreamContent(next) ? -1 : -2;
  }
  return -1;
}

function hasStreamContent(item: TimelineItem): boolean {
  return item.kind === 'assistant' || item.kind === 'thinking' ? /\S/.test(item.text) : true;
}

function appendChunk(previous: TimelineItem, chunk: TimelineItem): TimelineItem {
  const seqRange = unionSeqRange(previous.seqRange, chunk.seqRange);
  if (previous.kind === 'assistant' && chunk.kind === 'assistant') {
    return {
      ...previous,
      text: `${previous.text}${chunk.text}`,
      streaming: true,
      ...(seqRange ? { seqRange } : {}),
    };
  }
  if (previous.kind === 'thinking' && chunk.kind === 'thinking') {
    return {
      ...previous,
      text: `${previous.text}${chunk.text}`,
      done: false,
      ...(seqRange ? { seqRange } : {}),
    };
  }
  return chunk;
}

/** 新条目落到流式 assistant 后面时清掉 streaming，避免「工作中」判断失真。 */
function clearStreamingBefore(items: TimelineItem[], at: number): void {
  const previous = items[at - 1];
  if (previous?.kind !== 'assistant' || !previous.streaming) return;
  items[at - 1] = { ...previous, streaming: false };
}

/**
 * 把本回合（往回到上一条用户消息为止）里还没结束的 thinking 收尾，时长算到新条目出现为止。
 * 否则一段思考要等整个回合结束才从「思考中…」变成完成态。
 */
function finishThinkingBefore(items: TimelineItem[], at: number, endedAt: number): void {
  for (let index = at - 1; index >= 0; index -= 1) {
    const item = items[index]!;
    if (item.kind === 'user') return;
    if (item.kind === 'thinking' && !item.done) {
      items[index] = { ...item, done: true, durationMs: Math.max(0, endedAt - item.createdAt) };
    }
  }
}

type IdentityIndex = Map<string, number>;

function itemIdentities(item: TimelineItem): string[] {
  if (item.kind !== 'user') return [item.id];
  return [item.id, ...(item.messageId ? [`message:${item.messageId}`] : []), ...(item.clientMessageId ? [`client:${item.clientMessageId}`] : [])];
}

function buildIdentityIndex(items: TimelineItem[]): IdentityIndex {
  const index: IdentityIndex = new Map();
  for (let at = 0; at < items.length; at += 1) indexItem(index, items[at]!, at);
  return index;
}

function indexItem(index: IdentityIndex, item: TimelineItem, at: number): void {
  for (const identity of itemIdentities(item)) index.set(identity, at);
}

function findIdentity(index: IdentityIndex, item: TimelineItem): number | undefined {
  for (const identity of itemIdentities(item)) {
    const at = index.get(identity);
    if (at !== undefined) return at;
  }
  return undefined;
}

/** seq 覆盖索引：用于把直播合并条目和 projected 行按范围对上。 */
const MAX_COVERAGE_RANGE = 64;
type CoverageIndex = Map<string, number>;

function coverageKeys(range: SeqRange | undefined): string[] | null {
  if (!range) return null;
  const span = range.end - range.start + 1;
  if (span <= 0 || span > MAX_COVERAGE_RANGE) return null;
  const keys: string[] = [];
  for (let seq = range.start; seq <= range.end; seq += 1) keys.push(`${range.epoch}:${seq}`);
  return keys;
}

function buildCoverageIndex(items: TimelineItem[]): CoverageIndex {
  const index: CoverageIndex = new Map();
  for (let at = 0; at < items.length; at += 1) indexCoverage(index, items[at]!, at);
  return index;
}

function indexCoverage(index: CoverageIndex, item: TimelineItem, at: number): void {
  for (const key of coverageKeys(item.seqRange) ?? []) index.set(key, at);
}

function findCoverageMatch(index: CoverageIndex, items: TimelineItem[], incoming: TimelineItem): number | undefined {
  const keys = coverageKeys(incoming.seqRange);
  if (!keys) return undefined;
  for (const key of keys) {
    const at = index.get(key);
    const candidate = at === undefined ? undefined : items[at];
    if (!candidate || !alignable(candidate, incoming)) continue;
    return at;
  }
  return undefined;
}

/** 只有同类型、同一 message / turn 的条目才能按范围合并。 */
function alignable(candidate: TimelineItem, incoming: TimelineItem): boolean {
  if (candidate.kind !== incoming.kind) return false;
  if (candidate.kind === 'assistant' && incoming.kind === 'assistant') {
    return (candidate.messageId !== undefined && candidate.messageId === incoming.messageId)
      || (candidate.turnId !== undefined && candidate.turnId === incoming.turnId);
  }
  if (candidate.kind === 'thinking' && incoming.kind === 'thinking') {
    return candidate.turnId === incoming.turnId;
  }
  return false;
}

function unionSeqRange(left: SeqRange | undefined, right: SeqRange | undefined): SeqRange | undefined {
  if (!left) return right;
  if (!right) return left;
  if (left.epoch !== right.epoch) return right;
  return { epoch: left.epoch, start: Math.min(left.start, right.start), end: Math.max(left.end, right.end) };
}

export function retireTimelineItems(
  items: TimelineItem[],
  retirements: { seq: number; retireFromSeq: number }[],
): TimelineItem[] {
  if (retirements.length === 0) return items;
  const kept = items.filter((item) => {
    const range = item.seqRange;
    if (!range) return true;
    return !retirements.some((retirement) => overlaps(range, retirement.retireFromSeq, retirement.seq));
  });
  return kept.length === items.length ? items : kept;
}

function overlaps(range: SeqRange, start: number, end: number): boolean {
  return range.start < end && range.end >= start;
}

export function mapAgentConfig(agent: PaseoAgent, provider: Provider | undefined): AgentConfig {
  const modelId = agent.model ?? provider?.models[0]?.id ?? '';
  const thinkingId = agent.effectiveThinkingOptionId
    ?? agent.thinkingOptionId
    ?? provider?.defaultThinkingByModel?.[modelId]
    ?? provider?.thinking[0]?.id
    ?? '';
  const defaultMode = provider?.defaultModeId;
  const modeId = agent.currentModeId
    ?? (defaultMode && provider?.modes.some((mode) => mode.id === defaultMode) ? defaultMode : provider?.modes[0]?.id)
    ?? '';
  return { provider: agent.provider, modelId, thinkingId, modeId };
}

/** tool 输入输出超过这个长度就截断保存，避免全文常驻内存和 SQLite。 */
export const TOOL_TEXT_LIMIT = 8 * 1024;

/**
 * 截断按“原始文本”计算长度，本地化后的 key/参数不占配额；返回新数组，未截断时保持原引用。
 */
export function truncateSections(sections: ToolSection[] | undefined): { sections?: ToolSection[]; truncated: boolean } {
  if (!sections || sections.length === 0) return { truncated: false };
  let budget = TOOL_TEXT_LIMIT;
  let truncated = false;
  const kept: ToolSection[] = [];
  for (const section of sections) {
    if (truncated) break;
    if (!('text' in section.value)) {
      kept.push(section);
      continue;
    }
    const text = section.value.text;
    if (text.length > budget) {
      kept.push({ ...section, value: { text: text.slice(0, budget) } });
      truncated = true;
      budget = 0;
      continue;
    }
    budget -= text.length;
    kept.push(section);
  }
  return truncated ? { sections: kept, truncated } : { sections, truncated: false };
}

const key = (key: Extract<LocalizedText, { key: unknown }>['key'], params?: Record<string, string | number>): LocalizedText =>
  params ? { key, params } : { key };
const text = (value: string): LocalizedText => ({ text: value });
const valueSection = (value: LocalizedText): ToolSection => ({ value });
const labeled = (label: LocalizedText, value: LocalizedText): ToolSection => ({ label, value });

function textSections(sections: (string | undefined)[]): ToolSection[] {
  return sections.flatMap((entry) => (entry ? [valueSection(text(entry))] : []));
}

function mapToolCall(item: ToolCallTimelineItem, id: string, createdAt: number, seqRange: SeqRange): TimelineItem {
  const presentation = presentToolDetail(item.detail, item.name, item.input);
  const error = item.status === 'failed' ? formatError(item.error) : undefined;
  const input = truncateSections(presentation.input);
  const output = truncateSections(error ? [valueSection(error)] : presentation.output);
  return {
    kind: 'tool',
    id,
    createdAt,
    seqRange,
    tool: toolKind(item.detail.type),
    // MCP 调用用「server · tool」作标题（原始数据），provider 自己的工具名对用户没意义。
    title: item.mcp ? text(`${item.mcp.server} · ${item.mcp.tool}`) : presentation.title,
    ...(input.sections?.length ? { input: input.sections } : {}),
    ...(output.sections?.length ? { output: output.sections } : {}),
    ...(presentation.diff ? { diff: presentation.diff } : {}),
    status: item.status === 'running' ? 'running' : item.status === 'completed' ? 'done' : 'error',
    ...(input.truncated || output.truncated ? { truncated: true } : {}),
  };
}

/**
 * 把协议里的工具详情转成“可读字段 + 本地化标签”。只有标签和固定短语走翻译 key，命令、路径、
 * 文件内容等原始数据保持 { text }，换语言时旧条目也能正确重绘。
 */
function presentToolDetail(
  detail: ToolCallDetail,
  fallbackName: string,
  rawInput?: unknown,
): { title: LocalizedText; input?: ToolSection[]; output?: ToolSection[]; diff?: DiffSummary } {
  switch (detail.type) {
    case 'shell': {
      const command = firstLine(detail.command);
      return {
        title: command ? key('tool.title.command', { command }) : key('tool.title.generic'),
        input: [
          ...(detail.cwd ? [labeled(key('tool.label.directory'), text(detail.cwd))] : []),
          valueSection(text(`$ ${detail.command}`)),
        ],
        output: detail.output ? [valueSection(text(detail.output))] : undefined,
      };
    }
    case 'read':
      return {
        title: key('tool.title.read', { path: detail.filePath }),
        input: detail.offset !== undefined || detail.limit !== undefined
          ? [valueSection(detail.limit === undefined
            ? key('tool.range.all', { offset: detail.offset ?? 0 })
            : key('tool.range.withLimit', { offset: detail.offset ?? 0, limit: detail.limit }))]
          : undefined,
        output: detail.content ? [valueSection(text(detail.content))] : undefined,
      };
    case 'edit': {
      const diff = editDiff(detail);
      // 解析不出逐行 diff 时，退回原来的纯文本展示（unifiedDiff 优先，其次 old / new）。
      const fallback = detail.unifiedDiff
        ? [valueSection(text(detail.unifiedDiff))]
        : [
          ...(detail.oldString ? [labeled(key('tool.label.original'), text(detail.oldString))] : []),
          ...(detail.newString ? [labeled(key('tool.label.updated'), text(detail.newString))] : []),
        ];
      return {
        title: key('tool.title.edit', { path: detail.filePath }),
        // 有 diff 时不再重复输出同一段纯文本。
        input: diff ? undefined : fallback,
        ...(diff ? { diff } : {}),
      };
    }
    case 'write': {
      const diff = detail.content ? writeDiff(detail.content) : undefined;
      return {
        title: key('tool.title.write', { path: detail.filePath }),
        input: diff ? undefined : detail.content ? [valueSection(text(detail.content))] : undefined,
        ...(diff ? { diff } : {}),
      };
    }
    case 'search': {
      const results = detail.webResults?.map((result) => `${result.title}\n${result.url}`).join('\n\n')
        ?? detail.filePaths?.join('\n');
      return {
        title: key('tool.title.search', { query: detail.query }),
        input: detail.toolName ? [labeled(key('tool.label.method'), text(detail.toolName))] : undefined,
        output: detail.content
          ? [valueSection(text(detail.content))]
          : results
            ? [valueSection(text(results))]
            : countSummary(detail.numFiles, detail.numMatches),
      };
    }
    case 'fetch':
      return {
        title: key('tool.title.fetch', { url: detail.url }),
        input: detail.prompt ? [valueSection(text(detail.prompt))] : undefined,
        output: detail.result
          ? [valueSection(text(detail.result))]
          : [
            ...(detail.code ? [labeled(key('tool.label.status'), text(`${detail.code} ${detail.codeText ?? ''}`.trim()))] : []),
            ...(detail.bytes ? [valueSection(key('tool.label.bytes', { size: detail.bytes }))] : []),
          ],
      };
    case 'worktree_setup':
      return {
        title: key('tool.title.worktree', { branch: detail.branchName }),
        input: detail.worktreePath ? [valueSection(text(detail.worktreePath))] : undefined,
        output: textSections([
          detail.log,
          ...detail.commands.map((command) => `$ ${command.command}\n${command.log}`),
        ]),
      };
    case 'sub_agent': {
      const title = detail.description || detail.subAgentType;
      const actions = detail.actions?.map((action) => `${action.toolName}${action.summary ? `: ${action.summary}` : ''}`).join('\n');
      return {
        title: title ? text(title) : key('tool.title.subAgent'),
        input: detail.childSessionId ? [labeled(key('tool.label.session'), text(detail.childSessionId))] : undefined,
        output: detail.log ? [valueSection(text(detail.log))] : textSections([actions]),
      };
    }
    case 'plain_text': {
      const title = detail.label || fallbackName;
      return {
        title: title ? text(title) : key('tool.title.generic'),
        // 没有 text 时，回退到工具调用自带（未经整理）的原始输入。
        input: detail.text ? [valueSection(text(detail.text))] : rawSections(rawInput),
      };
    }
    case 'plan':
      return {
        title: key('tool.title.plan'),
        input: detail.text ? [valueSection(text(detail.text))] : undefined,
      };
    case 'unknown': {
      // 未知 / MCP 工具至少把原始输入输出（JSON 或纯文本）展示出来。
      const input = rawSections(detail.input);
      const output = rawSections(detail.output);
      return {
        title: fallbackName ? text(fallbackName) : key('tool.title.unknown'),
        input: input ?? (output ? undefined : [valueSection(key('tool.unsupported'))]),
        output,
      };
    }
  }
}

function editDiff(detail: Extract<ToolCallDetail, { type: 'edit' }>): DiffSummary | undefined {
  // Claude / Codex 给标准 unified diff；Pi / omp 给带行号的显示用 diff。
  if (detail.unifiedDiff) return parseUnifiedDiff(detail.unifiedDiff) ?? parseNumberedDiff(detail.unifiedDiff);
  if (detail.oldString === undefined && detail.newString === undefined) return undefined;
  return diffLines(detail.oldString ?? '', detail.newString ?? '');
}

/** 未知工具的原始值：字符串原样，其余 JSON.stringify；空值不生成 section。 */
function rawSections(value: unknown): ToolSection[] | undefined {
  const rendered = rawText(value);
  return rendered === undefined ? undefined : [valueSection(text(rendered))];
}

function rawText(value: unknown): string | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value === 'string') return value.trim() ? value : undefined;
  const mcpText = mcpTextContent(value);
  if (mcpText !== undefined) return mcpText.trim() ? mcpText : undefined;
  if (isEmptyValue(value)) return undefined;
  try {
    return JSON.stringify(value, null, 2) ?? undefined;
  } catch {
    return undefined;
  }
}

/** MCP 风格的 `[{type:'text',text}]` / `{content:[…]}` 直接拼文本，不展示 JSON。 */
function mcpTextContent(value: unknown): string | undefined {
  const blocks = Array.isArray(value)
    ? value
    : isRecord(value) && Array.isArray(value.content)
      ? value.content
      : undefined;
  if (!blocks) return undefined;
  const parts = blocks.flatMap((block) => (
    isRecord(block) && block.type === 'text' && typeof block.text === 'string' ? [block.text] : []
  ));
  return parts.length ? parts.join('\n') : undefined;
}

function isEmptyValue(value: unknown): boolean {
  if (Array.isArray(value)) return value.length === 0;
  if (isRecord(value)) return Object.keys(value).length === 0;
  return false;
}

function timelineItemId(item: AgentTimelineItem, epoch: string, seq: number): string {
  if (item.type === 'user_message' && (item.clientMessageId || item.messageId)) {
    return item.clientMessageId ?? item.messageId!;
  }
  if (item.type === 'assistant_message' && item.messageId) return item.messageId;
  if (item.type === 'tool_call') return `tool:${item.callId}`;
  if (item.type === 'plugin') return `plugin:${item.pluginId}:${item.id}`;
  return `${epoch}:${seq}`;
}

/**
 * 同一条目再次出现时的合并。projected 页是权威内容（替换），直播分片按官方 reducer 追加文本。
 * 未变化的条目返回原对象，保证列表引用稳定。
 */
function mergeStableItem(previous: TimelineItem, next: TimelineItem, options: MergeOptions = {}): TimelineItem {
  const seqRange = unionSeqRange(previous.seqRange, next.seqRange);
  if (previous.kind === 'user' && next.kind === 'user') {
    const attachments = mergeAttachments(previous, next);
    const merged: TimelineItem = {
      ...next,
      ...(attachments ? { attachments } : {}),
      ...(previous.sendStatus && next.sendStatus === undefined ? { sendStatus: previous.sendStatus } : {}),
      ...(next.sendStatus === 'sending' || next.sendStatus === 'sent'
        ? {}
        : next.sendError ?? previous.sendError ? { sendError: next.sendError ?? previous.sendError } : {}),
      ...(seqRange ? { seqRange } : {}),
      id: previous.id,
      createdAt: previous.createdAt,
    };
    return sameItem(previous, merged) ? previous : merged;
  }
  const base: TimelineItem = options.live && previous.kind === 'assistant' && next.kind === 'assistant'
    ? { ...previous, text: previous.text + next.text, streaming: true, ...(seqRange ? { seqRange } : {}) }
    : { ...next, ...(seqRange ? { seqRange } : {}), id: previous.id, createdAt: previous.createdAt } as TimelineItem;
  return sameItem(previous, base) ? previous : base;
}

/**
 * 远端确认只补 uploaded 元数据；本机刚发的图片仍指向本地文件，否则会立刻变成「仅保留在电脑」。
 * 内容没变时返回原数组 / 原附件对象，保持条目引用稳定（否则每次页合并都会让带附件的消息重绘）。
 */
function mergeAttachments(previous: UserItem, next: UserItem): Attachment[] | undefined {
  const local = previous.attachments;
  const remote = next.attachments;
  if (!local?.length) return remote;
  if (!remote?.length) return local;
  let changed = remote.length !== local.length;
  const merged = remote.map((attachment) => {
    const match = local.find(
      (entry) => entry.id === attachment.id || (entry.uploaded?.id !== undefined && entry.uploaded.id === attachment.id),
    );
    if (!match) {
      changed = true;
      return attachment;
    }
    const candidate: Attachment = {
      ...attachment,
      ...(match.uri && !attachment.uri ? { uri: match.uri } : {}),
      ...(match.width !== undefined && attachment.width === undefined ? { width: match.width } : {}),
      ...(match.height !== undefined && attachment.height === undefined ? { height: match.height } : {}),
    };
    if (sameAttachment(match, candidate)) return match;
    changed = true;
    return candidate;
  });
  return changed ? merged : local;
}

function sameAttachment(left: Attachment, right: Attachment): boolean {
  return left === right || (
    left.id === right.id
    && left.kind === right.kind
    && left.name === right.name
    && left.uri === right.uri
    && left.mimeType === right.mimeType
    && left.size === right.size
    && left.width === right.width
    && left.height === right.height
    && left.uploadStatus === right.uploadStatus
    && left.progress === right.progress
    && left.uploadError === right.uploadError
    && sameUploaded(left.uploaded, right.uploaded)
  );
}

function sameUploaded(left: Attachment['uploaded'], right: Attachment['uploaded']): boolean {
  if (left === right) return true;
  if (!left || !right) return false;
  return left.id === right.id
    && left.fileName === right.fileName
    && left.mimeType === right.mimeType
    && left.size === right.size
    && left.path === right.path;
}

const sameItem = (left: TimelineItem, right: TimelineItem): boolean => {
  if (left === right) return true;
  if (left.kind !== right.kind || left.id !== right.id || left.createdAt !== right.createdAt) return false;
  if (left.seqRange?.epoch !== right.seqRange?.epoch
    || left.seqRange?.start !== right.seqRange?.start
    || left.seqRange?.end !== right.seqRange?.end) return false;
  switch (left.kind) {
    case 'user':
      return right.kind === 'user'
        && left.text === right.text
        && left.messageId === right.messageId
        && left.clientMessageId === right.clientMessageId
        && left.sendStatus === right.sendStatus
        && left.sendError === right.sendError
        && left.queued === right.queued
        && left.attachments === right.attachments;
    case 'assistant':
      return right.kind === 'assistant'
        && left.text === right.text
        && left.messageId === right.messageId
        && left.streaming === right.streaming
        && left.error === right.error
        && left.turnId === right.turnId;
    case 'thinking':
      return right.kind === 'thinking'
        && left.text === right.text
        && left.done === right.done
        && left.durationMs === right.durationMs
        && left.turnId === right.turnId;
    case 'tool':
      return right.kind === 'tool'
        && sameLocalized(left.title, right.title)
        && left.tool === right.tool
        && sameSections(left.input, right.input)
        && sameSections(left.output, right.output)
        && left.status === right.status
        && left.truncated === right.truncated
        && left.compaction === right.compaction
        && left.compactionTrigger === right.compactionTrigger
        && left.compactionPreTokens === right.compactionPreTokens
        && sameDiff(left.diff, right.diff);
    case 'permission':
      return right.kind === 'permission'
        && sameLocalized(left.title, right.title)
        && left.tool === right.tool
        && left.detail === right.detail
        && left.status === right.status
        && left.requestKind === right.requestKind
        && left.dismissLabel === right.dismissLabel
        && sameQuestions(left.questions, right.questions)
        && sameActions(left.actions, right.actions)
        && sameAnswers(left.answers, right.answers);
    case 'turn_end':
      return right.kind === 'turn_end'
        && left.status === right.status
        && left.durationMs === right.durationMs;
  }
};

const sameLocalized = (left: LocalizedText, right: LocalizedText): boolean => {
  if ('text' in left || 'text' in right) {
    return 'text' in left && 'text' in right && left.text === right.text;
  }
  if (left.key !== right.key) return false;
  return sameParams(left.params, right.params);
};

function sameParams(
  left: Record<string, string | number> | undefined,
  right: Record<string, string | number> | undefined,
): boolean {
  if (left === right) return true;
  if (!left || !right) return false;
  const leftKeys = Object.keys(left);
  if (leftKeys.length !== Object.keys(right).length) return false;
  return leftKeys.every((entry) => left[entry] === right[entry]);
}

function sameSections(left: ToolSection[] | undefined, right: ToolSection[] | undefined): boolean {
  if (left === right) return true;
  if (!left || !right || left.length !== right.length) return false;
  return left.every((section, index) => {
    const other = right[index]!;
    if (section.label === undefined || other.label === undefined) {
      if (section.label !== other.label) return false;
    } else if (!sameLocalized(section.label, other.label)) {
      return false;
    }
    return sameLocalized(section.value, other.value);
  });
}

function sameDiff(left: DiffSummary | undefined, right: DiffSummary | undefined): boolean {
  if (left === right) return true;
  if (!left || !right) return false;
  if (left.added !== right.added
    || left.removed !== right.removed
    || left.truncated !== right.truncated
    || left.lines.length !== right.lines.length) return false;
  return left.lines.every((line, index) => {
    const other = right.lines[index]!;
    return line.kind === other.kind
      && line.text === other.text
      && line.oldNo === other.oldNo
      && line.newNo === other.newNo;
  });
}

function sameQuestions(left: PermissionItem['questions'], right: PermissionItem['questions']): boolean {
  if (left === right) return true;
  if (!left || !right || left.length !== right.length) return false;
  return left.every((question, index) => {
    const other = right[index]!;
    return question.question === other.question
      && question.header === other.header
      && question.multiSelect === other.multiSelect
      && question.allowOther === other.allowOther
      && question.allowEmpty === other.allowEmpty
      && question.placeholder === other.placeholder
      && question.dismissLabel === other.dismissLabel
      && question.options.length === other.options.length
      && question.options.every((option, at) => option.label === other.options[at]?.label
        && option.description === other.options[at]?.description);
  });
}

function sameActions(left: PermissionItem['actions'], right: PermissionItem['actions']): boolean {
  if (left === right) return true;
  if (!left || !right || left.length !== right.length) return false;
  return left.every((action, index) => {
    const other = right[index]!;
    return action.id === other.id
      && action.label === other.label
      && action.behavior === other.behavior
      && action.variant === other.variant;
  });
}

function sameAnswers(left: Record<string, string> | undefined, right: Record<string, string> | undefined): boolean {
  if (left === right) return true;
  if (!left || !right) return false;
  return sameParams(left, right);
}

/**
 * compaction 复用 tool 条目（`tool: 'other'`）的标记：loading / completed 是两个单独的 timeline 条目，
 * 靠这个标记把它们合到同一行。
 */
export function isCompactionItem(item: TimelineItem): item is ToolItem {
  return item.kind === 'tool' && item.compaction === true;
}

/** 收尾时把还在跑的 compaction 行改成完成态（标题也从“正在压缩”改成“已压缩”）。 */
export function finishCompactionItem(item: ToolItem): ToolItem {
  return { ...item, status: 'done', title: { key: 'tool.title.compacted' } };
}

/**
 * completed 行接管最近一条未完成的 compaction 行的 id / createdAt：
 * projected 历史里只有 completed 这一条（没有 loading），所以没有服务端身份要保留，
 * 复用它才能原地替换，不会留下一条永远转圈的“正在压缩上下文…”。
 */
function adoptOpenCompaction(items: TimelineItem[], next: TimelineItem): TimelineItem {
  if (!isCompactionItem(next) || next.status !== 'done') return next;
  let open: ToolItem | undefined;
  for (let at = items.length - 1; at >= 0; at -= 1) {
    const item = items[at]!;
    if (isCompactionItem(item) && item.status === 'running') {
      open = item;
      break;
    }
  }
  if (!open) return next;
  const seqRange = unionSeqRange(open.seqRange, next.seqRange);
  return { ...next, id: open.id, createdAt: open.createdAt, ...(seqRange ? { seqRange } : {}) };
}

/** 权限详情只拼原始输入，不带翻译：换语言不影响已缓存的审批记录。 */
function permissionDetail(request: AgentPermissionRequest): string {
  if (request.description) return request.description;
  if (request.detail) {
    const detail = presentToolDetail(request.detail, request.name);
    const raw = [detail.input, detail.output]
      .flatMap((sections) => (sections ?? []).map((section) => ('text' in section.value ? section.value.text : '')))
      .filter(Boolean)
      .join('\n\n');
    return raw || request.name;
  }
  if (!request.input) return request.name;
  const lines = Object.entries(request.input).flatMap(([name, value]) => {
    if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
      return [`${name}: ${String(value)}`];
    }
    return [];
  });
  return lines.join('\n') || request.name;
}

function formatError(error: unknown): LocalizedText {
  if (error instanceof Error) return text(error.message);
  if (typeof error === 'string') return text(error);
  return key('tool.errorFallback');
}

function firstLine(value: string): string {
  return value.split(/\r?\n/, 1)[0]?.trim() || '';
}

function countSummary(files?: number, matches?: number): ToolSection[] | undefined {
  if (files === undefined && matches === undefined) return undefined;
  return [valueSection(key('tool.matches', { count: matches ?? 0, files: files ?? 0 }))];
}

function uniqueOptions(options: Option[]): Option[] {
  const seen = new Set<string>();
  return options.filter((option) => {
    if (seen.has(option.id)) return false;
    seen.add(option.id);
    return true;
  });
}

function toolKind(type: string): 'read' | 'edit' | 'shell' | 'search' | 'web' | 'todo' | 'other' {
  if (type === 'shell') return 'shell';
  if (type === 'read') return 'read';
  if (type === 'edit' || type === 'write') return 'edit';
  if (type === 'search') return 'search';
  if (type === 'fetch') return 'web';
  if (type === 'plan') return 'todo';
  return 'other';
}

function platformForPath(path?: string): Host['platform'] {
  if (path && /^[A-Za-z]:[\\/]/.test(path)) return 'windows';
  if (path?.startsWith('/Users/')) return 'mac';
  return 'linux';
}
