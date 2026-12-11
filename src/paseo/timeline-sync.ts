import type { CachedCursor } from './cache';
import { mapTimelineItem, mergeTimelineItems } from './mappers';
import type { AgentTimelineItem } from '@getpaseo/protocol/agent-types';
import type { TimelineItem } from '@/types';

export type TimelinePageEntry = {
  item: AgentTimelineItem;
  timestamp: string;
  seqStart: number;
  seqEnd: number;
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
};

export function mergeTimelinePage(
  current: TimelineItem[],
  cursor: CachedCursor | undefined,
  page: TimelinePage,
  direction: 'tail' | 'before' | 'after',
): { items: TimelineItem[]; cursor: CachedCursor; rebuilt: boolean } {
  const incoming = page.entries.flatMap((entry) => {
    const item = mapTimelineItem(entry.item, entry.timestamp, page.epoch, entry.seqStart);
    return item ? [item] : [];
  });
  const rebuilt = direction === 'tail' || !cursor || page.reset || page.staleCursor || page.gap || cursor.epoch !== page.epoch;
  const items = rebuilt ? incoming : mergeTimelineItems(current, incoming, direction);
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
      hasOlder: page.hasOlder,
      hasNewer: page.hasNewer,
    }),
    rebuilt,
  };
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
