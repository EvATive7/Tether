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
  it('uses page cursors and preserves the opposite edge across catch-up and history pages', () => {
    const window = { minSeq: 0, maxSeq: 5000 };
    const first = mergeTimelinePage([], undefined, page('e', 'x', 100, {
      window, startCursor: { seq: 90 }, endCursor: { seq: 110 }, hasOlder: false,
    }), 'tail');
    expect(first.cursor).toMatchObject({ minSeq: 90, maxSeq: 110 });
    const second = mergeTimelinePage(first.items, first.cursor, page('e', 'y', 111, { window, hasNewer: true }), 'after');
    expect(second.cursor).toMatchObject({ minSeq: 90, maxSeq: 111, hasOlder: false, hasNewer: true });
    const third = mergeTimelinePage(second.items, second.cursor, page('e', 'z', 112, { window }), 'after');
    expect(third.cursor.maxSeq).toBe(112);
    const older = mergeTimelinePage(third.items, third.cursor, page('e', 'old', 70, { window, hasNewer: true }), 'before');
    expect(older.cursor).toMatchObject({ minSeq: 70, maxSeq: 112, hasOlder: true, hasNewer: false });
    const empty = { ...page('e', '', 1), window, entries: [], hasOlder: false };
    expect(mergeTimelinePage([], older.cursor, empty, 'before').cursor).toMatchObject({ minSeq: 70, maxSeq: 112, hasOlder: false });
    expect(mergeTimelinePage([], undefined, empty, 'tail').cursor.maxSeq).toBe(0);
    expect(mergeTimelinePage([], older.cursor, { ...empty, epoch: 'other' }, 'after').cursor.maxSeq).toBe(0);
  });

  it('advances through pages that contain no renderable items', () => {
    const first = mergeTimelinePage([], undefined, page('e', 'first', 1), 'tail');
    const ignored = mergeTimelinePage(first.items, first.cursor, page('e', '', 2, {
      entries: [{ item: { type: 'todo', items: [] }, timestamp: '2025-01-02T00:00:00Z', seqStart: 2, seqEnd: 4 }],
      window: { minSeq: 1, maxSeq: 100 },
    }), 'after');
    expect(ignored.items).toBe(first.items);
    expect(ignored.cursor.maxSeq).toBe(4);
  });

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

  it('derives a historical turn end row from the row carrying turnMetrics', () => {
    const withFooter = {
      epoch: 'epoch-1',
      entries: [
        {
          item: { type: 'assistant_message' as const, text: 'done', messageId: 'm-1' },
          timestamp: '1970-01-01T00:00:02.000Z',
          seqStart: 2,
          seqEnd: 2,
          turnId: 'turn-1',
          turnMetrics: [{ label: 'Duration', value: '2s' }],
        },
        {
          item: { type: 'assistant_message' as const, text: 'still going', messageId: 'm-2' },
          timestamp: '1970-01-01T00:00:03.000Z',
          seqStart: 3,
          seqEnd: 3,
          turnId: 'turn-2',
        },
      ],
      window: { minSeq: 2, maxSeq: 3 },
      hasOlder: false,
      hasNewer: false,
    };
    const merged = mergeTimelinePage([], undefined, withFooter, 'tail');
    expect(merged.items.map((item) => item.kind)).toEqual(['assistant', 'turn_end', 'assistant']);
    expect(merged.items[1]).toMatchObject({ id: 'turn-end:turn-1', status: 'completed', durationMs: 2000 });
  });

  it('deduplicates a historical footer against a local cancellation at the same position', () => {
    const first = mergeTimelinePage([], undefined, page('e', 'answer', 1), 'tail');
    const localEnd = { kind: 'turn_end' as const, id: 'local-end', createdAt: 2, status: 'canceled' as const,
      seqRange: { epoch: 'e', start: 1, end: 1 } };
    const fetched = { ...page('e', 'answer', 1), entries: [{ ...page('e', 'answer', 1).entries[0]!, turnMetrics: [] }] };
    const merged = mergeTimelinePage([...first.items, localEnd], first.cursor, fetched, 'tail');
    expect(merged.items).toEqual([...first.items, localEnd]);
  });

  it('keeps earlier pages and local pending messages when a same-epoch tail page refreshes', () => {
    const first = mergeTimelinePage([], undefined, page('epoch-1', 'first', 1), 'tail');
    const pending = {
      kind: 'user' as const,
      id: 'local-1',
      createdAt: 5,
      text: 'queued',
      sendStatus: 'sending' as const,
    };
    const tail = mergeTimelinePage([...first.items, pending], first.cursor, page('epoch-1', 'latest', 9), 'tail');
    // Rebuild the tail cache without replacing the store.
    expect(tail.rebuilt).toBe(true);
    expect(tail.replace).toBe(false);
    expect(tail.items.map((item) => item.id)).toEqual(['m-1', 'local-1', 'm-9']);
    expect(tail.items[0]).toBe(first.items[0]);
  });

  it('replaces everything when the epoch changes', () => {
    const first = mergeTimelinePage([], undefined, page('epoch-1', 'first', 1), 'tail');
    const next = mergeTimelinePage(first.items, first.cursor, page('epoch-2', 'fresh', 7), 'tail');
    expect(next.replace).toBe(true);
    expect(next.rebuilt).toBe(true);
    expect(next.items.map((item) => item.id)).toEqual(['m-7']);
  });

  it('drops rows retired by a rewind so old content does not linger', () => {
    const first = mergeTimelinePage([], undefined, {
      ...page('epoch-1', 'one', 1),
      entries: [
        { item: { type: 'assistant_message' as const, text: 'one', messageId: 'm-1' }, timestamp: '1970-01-01T00:00:01.000Z', seqStart: 1, seqEnd: 1 },
        { item: { type: 'assistant_message' as const, text: 'two', messageId: 'm-2' }, timestamp: '1970-01-01T00:00:02.000Z', seqStart: 2, seqEnd: 2 },
      ],
      window: { minSeq: 1, maxSeq: 2 },
    }, 'tail');
    expect(first.items).toHaveLength(2);

    const rewound = mergeTimelinePage(first.items, first.cursor, {
      ...page('epoch-1', 'rewritten', 1),
      entries: [{ item: { type: 'assistant_message' as const, text: 'rewritten', messageId: 'm-1' }, timestamp: '1970-01-01T00:00:01.000Z', seqStart: 1, seqEnd: 1 }],
      window: { minSeq: 1, maxSeq: 1 },
      retirements: [{ seq: 3, retireFromSeq: 2 }],
    }, 'after');
    expect(rewound.items.map((item) => item.id)).toEqual(['m-1']);
    expect(rewound.items[0]).toMatchObject({ text: 'rewritten' });
  });
});
