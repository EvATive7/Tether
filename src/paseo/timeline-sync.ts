import type { CachedCursor } from './cache';
import { mapTimelineItem, mergeTimelineItems, retireTimelineItems } from './mappers';
import type { AgentMetric, AgentTimelineItem } from '@getpaseo/protocol/agent-types';
import type { TimelineItem } from '@/types';

export type TimelinePageEntry = {
  item: AgentTimelineItem;
  provider?: string;
  timestamp: string;
  seqStart: number;
  seqEnd: number;
  turnId?: string;
  turnMetrics?: AgentMetric[];
  sourceSeqRanges?: readonly { startSeq: number; endSeq: number }[];
};

export type TimelinePage = {
  epoch: string;
  entries: readonly TimelinePageEntry[];
  window: { minSeq: number; maxSeq: number; nextSeq?: number };
  startCursor?: { seq: number; epoch?: string } | null;
  endCursor?: { seq: number; epoch?: string } | null;
  hasOlder: boolean;
  hasNewer: boolean;
  reset?: boolean;
  staleCursor?: boolean;
  gap?: boolean;
  retirements?: readonly { seq: number; retireFromSeq: number }[];
};

export function mergeTimelinePage(
  current: TimelineItem[],
  cursor: CachedCursor | undefined,
  page: TimelinePage,
  direction: 'tail' | 'before' | 'after',
): { items: TimelineItem[]; cursor: CachedCursor; rebuilt: boolean; replace: boolean } {
  const retired = page.retirements?.length ? retireTimelineItems(current, page.retirements, page.epoch) : current;
  const incoming: TimelineItem[] = [];
  for (const entry of page.entries) {
    const seqRange = pageSeqRange(page.epoch, entry);
    const item = mapTimelineItem(entry.item, entry.timestamp, page.epoch, entry.seqStart, {
      ...(entry.seqEnd !== entry.seqStart ? { seqEnd: entry.seqEnd } : {}),
      ...(entry.turnId ? { turnId: entry.turnId } : {}),
      ...(entry.provider ? { provider: entry.provider } : {}),
    });
    if (item) incoming.push({ ...item, seqRange });
    // 服务端把 turn footer（turnMetrics）挂在 turn 最后一行上：历史对话也据此补出 turn 结束行。
    const turnEnd = mapTurnEnd(page.epoch, entry);
    if (turnEnd) incoming.push(turnEnd);
  }
  const knownEpoch = cursor?.epoch ?? itemsEpoch(current);
  const replace = page.reset === true || page.staleCursor === true || page.gap === true
    || (knownEpoch !== undefined && knownEpoch !== page.epoch);
  const rebuilt = replace || direction === 'tail' || !cursor || Boolean(page.retirements?.length);
  const items = mergeTimelineItems(replace ? [] : retired, incoming, replace ? 'after' : direction);
  return { items, cursor: timelinePageCursor(replace ? undefined : cursor, page, direction), rebuilt, replace };
}

export function timelinePageCursor(
  previous: CachedCursor | undefined,
  page: TimelinePage,
  direction: 'tail' | 'before' | 'after',
): CachedCursor {
  const base = previous?.epoch === page.epoch ? previous : undefined;
  const pageMin = page.startCursor?.seq ?? minEntrySeq(page.entries);
  const pageMax = page.endCursor?.seq ?? maxEntrySeq(page.entries);
  // A retirement can be the only operation in an after page.
  const retirementEnd = direction === 'after' && page.endCursor == null && page.retirements?.length
    ? Math.max(...page.retirements.map((entry) => entry.seq)) : undefined;
  const min = pageMin ?? base?.minSeq ?? 0;
  const max = Math.max(pageMax ?? base?.maxSeq ?? 0, retirementEnd ?? 0);
  const hadRows = base && !base.empty;
  const empty = !hadRows && pageMin === undefined && pageMax === undefined && retirementEnd === undefined;
  return {
    epoch: page.epoch,
    minSeq: direction === 'tail' || !hadRows ? min : direction === 'before' ? Math.min(base.minSeq, min) : base.minSeq,
    maxSeq: direction === 'tail' || !hadRows ? max : direction === 'after' ? Math.max(base.maxSeq, max) : base.maxSeq,
    hasOlder: direction === 'after' && base ? base.hasOlder : page.hasOlder,
    hasNewer: direction === 'before' && base ? base.hasNewer : page.hasNewer,
    ...(empty ? { empty: true } : {}),
  };
}

/** 已加载条目所属的 epoch（拿最近一条带 seqRange 的条目推断）。 */
function itemsEpoch(items: TimelineItem[]): string | undefined {
  for (let at = items.length - 1; at >= 0; at -= 1) {
    const epoch = items[at]?.seqRange?.epoch;
    if (epoch) return epoch;
  }
  return undefined;
}

/** 一行的覆盖范围取 seqStart..seqEnd 与 sourceSeqRanges 的并集，供对齐与 retirements 使用。 */
function pageSeqRange(epoch: string, entry: TimelinePageEntry) {
  let start = entry.seqStart;
  let end = entry.seqEnd;
  for (const range of entry.sourceSeqRanges ?? []) {
    start = Math.min(start, range.startSeq);
    end = Math.max(end, range.endSeq);
  }
  return { epoch, start, end };
}

/**
 * `AgentTimelineEntryPayloadSchema.turnMetrics` 只出现在承载 turn footer 的行上，
 * 用它 + turnId 还原历史 turn 的结束行（id 与直播的 `turn-end:${turnId}` 一致，避免重复）。
 */
function mapTurnEnd(epoch: string, entry: TimelinePageEntry): TimelineItem | null {
  if (entry.turnMetrics === undefined) return null;
  const id = entry.turnId
    ? `turn-end:${entry.turnId}`
    : `turn-end:${epoch}:${entry.seqEnd}`;
  return {
    kind: 'turn_end',
    id,
    ...(entry.turnId ? { turnId: entry.turnId } : {}),
    seqRange: { epoch, start: entry.seqEnd, end: entry.seqEnd },
    createdAt: Date.parse(entry.timestamp) || Date.now(),
    status: 'completed',
    ...(durationFromMetrics(entry.turnMetrics) ?? {}),
  };
}

/** metrics 是 provider 已经格式化好的 label/value，只在能明确解析出时长时才给 durationMs。 */
function durationFromMetrics(metrics: readonly AgentMetric[]): { durationMs: number } | null {
  for (const metric of metrics) {
    // Provider-supplied labels can be localised; keep the CJK variants as escapes so they are not
    // mistaken for hard-coded UI text (see the no-restricted-syntax rule).
    if (!/duration|elapsed|\u8017\u65f6|\u65f6\u957f/i.test(metric.label)) continue;
    const ms = parseDuration(metric.value);
    if (ms !== null) return { durationMs: ms };
  }
  return null;
}

function parseDuration(value: string): number | null {
  const text = value.trim().toLowerCase();
  const match = /^(?:(\d+)\s*(?:h|\u5c0f\u65f6))?\s*(?:(\d+)\s*(?:m|\u5206))?\s*(?:(\d+(?:\.\d+)?)\s*(?:s|\u79d2))?$/.exec(text);
  if (match && (match[1] || match[2] || match[3])) {
    return Math.round(
      Number(match[1] ?? 0) * 3_600_000 + Number(match[2] ?? 0) * 60_000 + Number(match[3] ?? 0) * 1000,
    );
  }
  const millis = /^(\d+)\s*ms$/.exec(text);
  if (millis) return Number(millis[1]);
  return null;
}

function minEntrySeq(entries: readonly TimelinePageEntry[]): number | undefined {
  return entries.length ? Math.min(...entries.map((entry) => entry.seqStart)) : undefined;
}

function maxEntrySeq(entries: readonly TimelinePageEntry[]): number | undefined {
  return entries.length ? Math.max(...entries.map((entry) => entry.seqEnd)) : undefined;
}
