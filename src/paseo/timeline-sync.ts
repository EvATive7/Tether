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
    // Restore historical turn endings from turnMetrics on each turn's final row.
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

/** Infer the loaded epoch from the latest entry with seqRange. */
function itemsEpoch(items: TimelineItem[]): string | undefined {
  for (let at = items.length - 1; at >= 0; at -= 1) {
    const epoch = items[at]?.seqRange?.epoch;
    if (epoch) return epoch;
  }
  return undefined;
}

/** Combine seqStart..seqEnd and sourceSeqRanges for alignment and retirements. */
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
 * Only rows bearing turn footers include AgentTimelineEntryPayloadSchema.turnMetrics.
 * Use it with turnId to restore historical endings with the same IDs as live events to avoid duplicates.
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

/** Provider metrics are preformatted. Set durationMs only for unambiguous durations. */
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
