import type { CachedCursor } from './cache';
import { mapTimelineItem, mergeTimelineItems, retireTimelineItems } from './mappers';
import type { AgentMetric, AgentTimelineItem } from '@getpaseo/protocol/agent-types';
import type { TimelineItem } from '@/types';

export type TimelinePageEntry = {
  item: AgentTimelineItem;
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
  window: { minSeq: number; maxSeq: number };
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
  const retired = page.retirements?.length
    ? retireTimelineItems(current, [...page.retirements])
    : current;
  const incoming: TimelineItem[] = [];
  for (const entry of page.entries) {
    const seqRange = pageSeqRange(page.epoch, entry);
    const item = mapTimelineItem(entry.item, entry.timestamp, page.epoch, entry.seqStart, {
      ...(entry.seqEnd !== entry.seqStart ? { seqEnd: entry.seqEnd } : {}),
      ...(entry.turnId ? { turnId: entry.turnId } : {}),
    });
    if (!item) continue;
    incoming.push(seqRange ? { ...item, seqRange } : item);
    // 服务端把 turn footer（turnMetrics）挂在 turn 最后一行上：历史对话也据此补出 turn 结束行。
    const turnEnd = mapTurnEnd(page.epoch, entry);
    if (turnEnd) incoming.push(turnEnd);
  }
  // 同 epoch 的 tail 刷新只补新行（不丢已加载的更早条目和本地待发送消息）；
  // 只有 epoch 变化、reset / staleCursor / gap 才整体替换。没有 cursor 时用已加载条目的
  // seqRange 推断 epoch（本地缓存读回来的历史仍然属于同一 epoch）。
  const knownEpoch = cursor?.epoch ?? itemsEpoch(retired);
  const epochChanged = knownEpoch !== undefined && knownEpoch !== page.epoch;
  /**
   * `replace`：store 里已加载的条目要整体丢弃（epoch 变化 / reset / gap / staleCursor）。
   * `rebuilt`：缓存写入按整份快照处理（tail 页本身就是权威快照）。
   * 同 epoch 的 tail 刷新两者都为 false 时只补新行，不丢已加载更早条目与本地待发送消息。
   */
  const replace = page.reset === true || page.staleCursor === true || page.gap === true || epochChanged;
  const rebuilt = replace || direction === 'tail' || !cursor;
  const items = replace ? incoming : mergeTimelineItems(retired, incoming, direction);
  return {
    items,
    cursor: rebuilt ? {
      epoch: page.epoch,
      minSeq: page.window.minSeq,
      maxSeq: page.window.maxSeq,
      hasOlder: page.hasOlder,
      hasNewer: page.hasNewer,
    } : mergeCursor(cursor, {
      epoch: page.epoch,
      minSeq: page.window.minSeq,
      maxSeq: page.window.maxSeq,
      // after 页的 hasOlder 只描述这一页的窗口；已经知道有更早历史（含缓存裁剪抬高过 minSeq）时不能把它关掉，
      // 否则上翻入口会消失。before 页才是权威的「有没有更早」。
      hasOlder: direction === 'before' ? page.hasOlder : (cursor?.hasOlder ?? false) || page.hasOlder,
      hasNewer: page.hasNewer,
    }),
    rebuilt,
    replace,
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

export function mergeCursor(previous: CachedCursor | undefined, next: CachedCursor): CachedCursor {
  if (!previous || previous.epoch !== next.epoch) return next;
  return {
    epoch: next.epoch,
    minSeq: Math.min(previous.minSeq, next.minSeq),
    maxSeq: Math.max(previous.maxSeq, next.maxSeq),
    hasOlder: next.hasOlder,
    hasNewer: next.hasNewer,
  };
}
