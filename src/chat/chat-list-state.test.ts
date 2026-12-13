import { describe, expect, it } from 'vitest';
import type { TimelineItem } from '@/types';
import { advanceList, initialDataReady, initialPosition, isStreamingChange, shouldFollow, tailChange, type ListSnapshot } from './chat-list-state';

const snapshot = (items: TimelineItem[], loaded = true): ListSnapshot => ({ id: 'agent', items, status: 'running', loaded });
const old = { kind: 'assistant' as const, id: 'old', text: 'cached', createdAt: 9999999999999 };
const live = { kind: 'assistant' as const, id: 'live', text: 'new', createdAt: 1, streaming: true };
const local = { kind: 'user' as const, id: 'local', text: 'send', createdAt: 1, sendStatus: 'sending' as const };

describe('chat list positioning', () => {
  it('waits for readiness, actual measurement and the final offset, even across repeated layout passes', () => {
    expect(initialPosition(false, 0, false, 500, 28, 0)).toBe('wait');
    expect(initialPosition(false, 1, true, 500, 100, 0)).toBe('wait');
    expect(initialPosition(true, 0, false, 500, 28, 0)).toBe('show');
    expect(initialPosition(true, 2, false, 500, 0, 0)).toBe('wait');
    expect(initialPosition(true, 2, false, 500, 28, 0)).toBe('align');
    expect(initialPosition(true, 2, true, 500, 450, 0)).toBe('show');
    expect(initialPosition(true, 5, true, 500, 1200, 300)).toBe('align');
    expect(initialPosition(true, 5, true, 500, 1200, 700)).toBe('show');
  });

  it('can reveal offline history without activating fresh animations for the first online page', () => {
    const offline = { ...snapshot([old], false), offline: true };
    expect(initialDataReady(offline, false)).toBe(true);
    expect(initialDataReady(snapshot([], false), false)).toBe(false);
    expect(initialDataReady(snapshot([], false), true)).toBe(true);
    expect(initialDataReady(snapshot([local], false), false)).toBe(true);
    const cached = advanceList(undefined, offline);
    const page = advanceList(cached, snapshot([old, live]));
    expect(page.freshIds.size).toBe(0);
    expect(advanceList(page, page.snapshot)).toBe(page);
  });

  it('preserves a fresh draft row across migration and does not replay the send', () => {
    const draft = advanceList(undefined, { ...snapshot([local]), id: 'draft' }, true);
    expect(draft.change.follow).toBe('send');
    const agent = advanceList(draft, snapshot([{ ...local, sendStatus: 'sent' }]));
    expect(agent.freshIds).toBe(draft.freshIds);
    expect(agent.freshIds.has(local.id)).toBe(true);
    expect(agent.change.follow).toBe('none');
  });

  it('keeps the initial load and prepends out of fresh animations regardless of clocks', () => {
    const initial = snapshot([old]);
    expect(tailChange(snapshot([], false), initial).fresh).toEqual([]);
    const more = snapshot([{ ...old, id: 'history' }, old]);
    expect(tailChange(initial, more)).toEqual({ follow: 'none', fresh: [] });
    expect(tailChange(more, snapshot([...more.items, live]))).toEqual({ follow: 'tail', fresh: [live] });
    expect(tailChange(more, initial).follow).toBe('none');
  });

  it('only follows a tail change while attached and not loading older history', () => {
    const initial = snapshot([old, live]);
    const growth = snapshot([old, { ...live, text: 'new text' }]);
    expect(isStreamingChange(initial, growth)).toBe(true);
    expect(tailChange(initial, growth)).toEqual({ follow: 'tail', fresh: [] });
    expect(shouldFollow('tail', true, false)).toBe(true);
    expect(shouldFollow('tail', false, false)).toBe(false);
    expect(shouldFollow('tail', true, true)).toBe(false);
    expect(shouldFollow(tailChange(initial, initial).follow, true, false)).toBe(false);
    expect(tailChange(initial, snapshot([old, { ...live, streaming: false }])).follow).toBe('none');
    const thought = { kind: 'thinking' as const, id: 't', text: 'first', done: false, createdAt: 1 };
    expect(tailChange(snapshot([thought]), snapshot([{ ...thought, text: 'first part' }])).follow).toBe('tail');
  });

  it('keeps a batched send event through a status-only update without firing twice', () => {
    const start = advanceList(undefined, { ...snapshot([old]), status: 'idle' });
    const sent = advanceList(start, { ...snapshot([old, local]), status: 'idle' });
    const running = advanceList(sent, { ...sent.snapshot, status: 'running' });
    expect(running.change).toBe(sent.change);
    expect(running.change.follow).toBe('send');
  });

  it('resumes on a local send but not on draft migration, confirmation, or remote history', () => {
    const draft = { ...snapshot([local]), id: 'draft' };
    const change = tailChange(snapshot([], false), draft);
    expect(change).toEqual({ follow: 'send', fresh: [local] });
    expect(shouldFollow(change.follow, false, false)).toBe(true);
    expect(tailChange(draft, snapshot([{ ...local, sendStatus: 'sent' }])).follow).toBe('none');
    expect(isStreamingChange({ ...snapshot([live]), id: 'draft' }, snapshot([{ ...live, text: 'new text' }]))).toBe(false);
  });
});
