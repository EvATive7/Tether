import { describe, expect, it } from 'vitest';

import { mergeRestoredDraft, presentQueue, queuePreview, withdrawOutcome } from './queue';
import type { QueuedMessage } from '@/types';

const queued = (id: string, partial: Partial<QueuedMessage> = {}): QueuedMessage => ({
  id,
  text: 'hello',
  attachments: [],
  state: 'queued',
  editable: true,
  ...partial,
});

describe('queue previews', () => {
  it('compresses whitespace and blank lines into one line', () => {
    expect(queuePreview('  first\n\n  second   third ')).toBe('first second third');
    expect(queuePreview('\n\n')).toBe('');
  });

  it('keeps an empty preview for attachment-only messages', () => {
    expect(presentQueue([queued('a', { text: '   ' })])[0]?.preview).toBe('');
  });
});

describe('queue rows', () => {
  it('counts attachments and keeps the order the host will send in', () => {
    const rows = presentQueue([
      queued('a', { text: 'one', attachments: [{ id: 'f1' } as never] }),
      queued('b', { text: 'two' }),
    ]);
    expect(rows.map((row) => row.id)).toEqual(['a', 'b']);
    expect(rows[0]?.attachmentCount).toBe(1);
    expect(rows[1]?.attachmentCount).toBe(0);
  });

  it('disables rows that are already dispatching or have a command in flight', () => {
    const rows = presentQueue(
      [queued('a', { state: 'dispatching' }), queued('b'), queued('c')],
      { busy: new Set(['b']) },
    );
    expect(rows.map((row) => row.disabled)).toEqual([true, true, false]);
  });

  it('does not let agent-authored messages be edited', () => {
    expect(presentQueue([queued('a', { editable: false })])[0]?.editable).toBe(false);
  });

  it('hides rows whose message already reached the timeline', () => {
    const rows = presentQueue(
      [queued('a', { state: 'dispatching' }), queued('b')],
      { deliveredIds: new Set(['a']) },
    );
    expect(rows.map((row) => row.id)).toEqual(['b']);
  });
});

describe('mergeRestoredDraft', () => {
  const attachment = (id: string) => ({ id, kind: 'file' as const, name: id, mimeType: 'text/plain', size: 1 });

  it('puts the message back when the composer is empty', () => {
    expect(mergeRestoredDraft({ text: '', attachments: [] }, { text: 'queued', attachments: [attachment('a')] }))
      .toEqual({ text: 'queued', attachments: [attachment('a')] });
    expect(mergeRestoredDraft({ text: '   \n ', attachments: [] }, { text: 'queued', attachments: [] }))
      .toEqual({ text: 'queued', attachments: [] });
  });

  it('appends after what the user is already typing, separated by a blank line', () => {
    expect(mergeRestoredDraft({ text: 'draft', attachments: [] }, { text: 'queued', attachments: [] }).text)
      .toBe('draft\n\nqueued');
  });

  it('appends attachments and drops duplicates by id', () => {
    const merged = mergeRestoredDraft(
      { text: 'draft', attachments: [attachment('a'), attachment('b')] },
      { text: 'queued', attachments: [attachment('b'), attachment('c')] },
    );
    expect(merged.attachments.map((entry) => entry.id)).toEqual(['a', 'b', 'c']);
  });

  it('keeps the composer untouched when the withdrawn message is empty', () => {
    expect(mergeRestoredDraft({ text: 'draft', attachments: [] }, { text: '', attachments: [] }))
      .toEqual({ text: 'draft', attachments: [] });
  });
});

describe('withdrawOutcome', () => {
  it('distinguishes a restored message from one already sending', () => {
    expect(withdrawOutcome({ withdrawn: true })).toBe('restored');
    expect(withdrawOutcome({ withdrawn: false })).toBe('already_sending');
  });
});
