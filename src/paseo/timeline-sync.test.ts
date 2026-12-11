import { describe, expect, it } from 'vitest';

import { mergeTimelinePage } from './timeline-sync';

const page = (epoch: string, text: string, seqStart: number, extra: Partial<Parameters<typeof mergeTimelinePage>[2]> = {}) => ({
  epoch,
  entries: [{ item: { type: 'assistant_message' as const, text, messageId: `m-${seqStart}` }, timestamp: '1970-01-01T00:00:01.000Z', seqStart, seqEnd: seqStart }],
  window: { minSeq: seqStart, maxSeq: seqStart },
  hasOlder: true,
  hasNewer: false,
  ...extra,
});

describe('timeline sync', () => {
  it('rebuilds on an epoch change, stale cursor, or protocol gap', () => {
    const existing = mergeTimelinePage([], undefined, page('epoch-1', 'old', 1), 'tail');
    const next = mergeTimelinePage(existing.items, existing.cursor, page('epoch-2', 'new', 9), 'after');
    expect(next.rebuilt).toBe(true);
    expect(next.items.map((item) => item.id)).toEqual(['m-9']);

    const stale = mergeTimelinePage(existing.items, existing.cursor, page('epoch-1', 'fresh', 3, { staleCursor: true }), 'after');
    expect(stale.rebuilt).toBe(true);
    expect(stale.items[0]).toMatchObject({ text: 'fresh' });

    const gap = mergeTimelinePage(existing.items, existing.cursor, page('epoch-1', 'gap', 4, { gap: true }), 'after');
    expect(gap.rebuilt).toBe(true);
  });

  it('merges after pages without changing existing references', () => {
    const first = mergeTimelinePage([], undefined, page('epoch-1', 'first', 1), 'tail');
    const second = mergeTimelinePage(first.items, first.cursor, {
      ...page('epoch-1', 'second', 2),
      entries: [
        ...page('epoch-1', 'first', 1).entries,
        ...page('epoch-1', 'second', 2).entries,
      ],
      window: { minSeq: 1, maxSeq: 2 },
    }, 'after');
    expect(second.items).toHaveLength(2);
    expect(second.items[0]).toBe(first.items[0]);
  });

  it('retains the earlier minSeq when a live same-epoch update advances the cursor', () => {
    const first = mergeTimelinePage([], undefined, page('epoch-1', 'first', 3), 'tail');
    const second = mergeTimelinePage(first.items, first.cursor, page('epoch-1', 'second', 8), 'after');
    expect(second.cursor).toMatchObject({ epoch: 'epoch-1', minSeq: 3, maxSeq: 8 });
  });

  it('prepends before pages in wire order', () => {
    const first = mergeTimelinePage([], undefined, page('epoch-1', 'newer', 3), 'tail');
    const olderPage = {
      ...page('epoch-1', 'older-2', 1),
      entries: [
        { item: { type: 'assistant_message' as const, text: 'older-1', messageId: 'm-0' }, timestamp: '1970-01-01T00:00:00.500Z', seqStart: 0, seqEnd: 0 },
        { item: { type: 'assistant_message' as const, text: 'older-2', messageId: 'm-1' }, timestamp: '1970-01-01T00:00:00.700Z', seqStart: 1, seqEnd: 1 },
      ],
      window: { minSeq: 0, maxSeq: 1 },
    };
    const merged = mergeTimelinePage(first.items, first.cursor, olderPage, 'before');
    expect(merged.items.map((item) => item.id)).toEqual(['m-0', 'm-1', 'm-3']);
  });
});
