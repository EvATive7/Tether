import { describe, expect, it } from 'vitest';

import { buildRows, processParts } from './timeline';
import type { AssistantItem, PermissionItem, ThinkingItem, ToolItem, TurnEndItem, UserItem } from '@/types';

const user = (id: string): UserItem => ({ kind: 'user', id, createdAt: 1, text: 'hi' });
const assistant = (id: string, text: string, streaming = false): AssistantItem =>
  ({ kind: 'assistant', id, createdAt: 2, text, ...(streaming ? { streaming: true } : {}) });
const thinking = (id: string, done: boolean): ThinkingItem => ({ kind: 'thinking', id, createdAt: 3, text: 'think', done });
const tool = (id: string, status: ToolItem['status']): ToolItem =>
  ({ kind: 'tool', id, createdAt: 4, tool: 'shell', title: { text: 'run' }, status });
const end = (id: string): TurnEndItem => ({ kind: 'turn_end', id, createdAt: 5, status: 'completed' });

describe('chat timeline rows', () => {
  it('does not show the working indicator while an assistant message is streaming', () => {
    const rows = buildRows([user('u'), assistant('a', 'partial', true)], 'running');
    expect(rows.some((row) => row.type === 'working')).toBe(false);
  });

  it('shows the working indicator when running without an active stream', () => {
    const rows = buildRows([user('u'), assistant('a', 'done', false)], 'running');
    expect(rows.some((row) => row.type === 'working')).toBe(true);
  });

  it('treats an in-progress thinking row and a running tool as busy', () => {
    expect(buildRows([user('u'), thinking('t', false)], 'running').some((row) => row.type === 'working')).toBe(false);
    expect(buildRows([user('u'), tool('tool:1', 'running')], 'running').some((row) => row.type === 'working')).toBe(false);
    expect(buildRows([user('u'), thinking('t', true)], 'running').some((row) => row.type === 'working')).toBe(true);
  });

  it.each(['explicit', 'turnId'])('keeps a steered message in the active turn (%s)', (how) => {
    const start = { ...user('u'), turnId: 'turn-1' };
    const compaction = { ...tool('compaction', 'running'), compaction: true, turnId: 'turn-1' };
    const steer = { ...user('steer'), ...(how === 'explicit' ? { continuesTimelineTurn: true } : { turnId: 'turn-1' }) };
    const active = buildRows([start, compaction, steer], 'running');
    expect(active.map((row) => row.type)).toEqual(['user', 'compaction', 'user']);
    const completed = buildRows([start, tool('work', 'done'), steer, assistant('answer', 'final'), end('end')], 'idle');
    expect(completed.map((row) => row.type)).toEqual(['user', 'process', 'user', 'text', 'end']);
    expect(completed.at(-1)).toMatchObject({ copyText: 'final', selectIds: ['answer'] });
  });

  it('shows a notification in place without counting it as the final answer', () => {
    const notice: AssistantItem = { ...assistant('notice', 'a notice'), notification: 'warning' };
    const rows = buildRows([user('u'), tool('work', 'done'), assistant('a', 'answer'), notice, end('end')], 'idle');
    expect(rows.map((row) => row.key)).toEqual(['u', 'process:work', 'a', 'notice', 'end']);
    expect(rows.at(-1)).toMatchObject({ copyText: 'answer', selectIds: ['a'] });
  });

  it('renders a turn end row with the turn text for copying', () => {
    const rows = buildRows([user('u'), assistant('a', 'answer'), end('e')], 'idle');
    const last = rows.at(-1);
    expect(last).toMatchObject({ type: 'end', copyText: 'answer' });
  });

  it('folds everything before the final answer of a turn into one process row', () => {
    const rows = buildRows([
      user('u'),
      thinking('t1', true),
      tool('tool:1', 'done'),
      assistant('a1', 'interim'),
      thinking('t2', true),
      tool('tool:2', 'done'),
      tool('tool:3', 'done'),
      assistant('a2', 'final'),
      assistant('a3', 'final, continued'),
      end('e'),
    ], 'idle');
    expect(rows.map((row) => row.type)).toEqual(['user', 'process', 'text', 'text', 'end']);
    const process = rows[1]!;
    expect(process).toMatchObject({ type: 'process', running: false });
    if (process.type !== 'process') throw new Error('expected a process row');
    expect(process.items.map((item) => item.id)).toEqual(['t1', 'tool:1', 'a1', 't2', 'tool:2', 'tool:3']);
    // The copy button only takes the final answer, not the interim reply.
    expect(rows.at(-1)).toMatchObject({ type: 'end', copyText: 'final\n\nfinal, continued', selectIds: ['a2', 'a3'] });
  });

  it('keeps one process row per turn and leaves plain answers alone', () => {
    const rows = buildRows([
      user('u1'), tool('tool:1', 'done'), assistant('a1', 'one'), end('e1'),
      user('u2'), assistant('a2', 'two'), end('e2'),
    ], 'idle');
    expect(rows.map((row) => row.type)).toEqual(['user', 'process', 'text', 'end', 'user', 'text', 'end']);
  });

  it('marks the last turn running until an answer starts, and pulls pending approvals out of the fold', () => {
    const pending: PermissionItem = {
      kind: 'permission', id: 'permission:1', createdAt: 6, title: { text: 'Bash' }, tool: 'shell', detail: 'ls', status: 'pending',
    };
    const rows = buildRows([user('u'), thinking('t', true), tool('tool:1', 'done'), pending], 'permission');
    expect(rows.map((row) => row.type)).toEqual(['user', 'process', 'permission']);
    expect(rows[1]).toMatchObject({ type: 'process', running: true });

    const answering = buildRows([user('u'), tool('tool:1', 'done'), assistant('a', 'partial', true)], 'running');
    expect(answering[1]).toMatchObject({ type: 'process', running: false });
  });

  it('copies every reply of a turn that ends without a final answer', () => {
    const rows = buildRows([user('u'), assistant('a', 'note'), tool('tool:1', 'error'), end('e')], 'idle');
    expect(rows.map((row) => row.type)).toEqual(['user', 'process', 'end']);
    expect(rows.at(-1)).toMatchObject({ type: 'end', copyText: 'note' });
  });

  it('keeps a compaction marker out of the fold and cuts the turn around it', () => {
    const compaction: ToolItem = {
      kind: 'tool', id: 'tool:compact', createdAt: 7, tool: 'other', compaction: true, title: { key: 'tool.title.compacted' }, status: 'done',
    };
    const rows = buildRows([
      user('u'),
      thinking('t1', true),
      tool('tool:1', 'done'),
      compaction,
      tool('tool:2', 'done'),
      assistant('a', 'final'),
      end('e'),
    ], 'idle');
    expect(rows.map((row) => row.type)).toEqual(['user', 'process', 'compaction', 'process', 'text', 'end']);
    if (rows[1]!.type !== 'process' || rows[3]!.type !== 'process') throw new Error('expected process rows');
    expect(rows[1]!.items.map((item) => item.id)).toEqual(['t1', 'tool:1']);
    expect(rows[3]!.items.map((item) => item.id)).toEqual(['tool:2']);
    expect(rows[4]).toMatchObject({ type: 'text', item: { text: 'final' } });
  });

  it('shows a running compaction as its own row instead of the working indicator', () => {
    const running: ToolItem = {
      kind: 'tool', id: 'tool:compact', createdAt: 7, tool: 'other', compaction: true, title: { key: 'tool.title.compacting' }, status: 'running',
    };
    const rows = buildRows([user('u'), thinking('t', true), running], 'running');
    expect(rows.map((row) => row.type)).toEqual(['user', 'process', 'compaction']);
    expect(rows.at(-1)).toMatchObject({ type: 'compaction', item: { status: 'running' } });
    expect(rows.some((row) => row.type === 'working')).toBe(false);
  });

  it('still shows the working indicator when an earlier turn left a compaction running', () => {
    const stale: ToolItem = {
      kind: 'tool', id: 'tool:compact', createdAt: 7, tool: 'other', compaction: true, title: { key: 'tool.title.compacting' }, status: 'running',
    };
    const rows = buildRows([user('u1'), stale, user('u2'), assistant('a', 'done', false)], 'running');
    expect(rows.some((row) => row.type === 'working')).toBe(true);
    expect(rows.filter((row) => row.type === 'compaction')).toHaveLength(1);
  });

  it('renders a compaction at the end of a turn after the fold', () => {
    const compaction: ToolItem = {
      kind: 'tool', id: 'tool:compact', createdAt: 7, tool: 'other', compaction: true, title: { key: 'tool.title.compacted' }, status: 'done',
    };
    const rows = buildRows([user('u'), assistant('a', 'note'), compaction, end('e')], 'idle');
    expect(rows.map((row) => row.type)).toEqual(['user', 'process', 'compaction', 'end']);
    // Copy reply text even without a final answer, as for turns ending in tools.
    expect(rows.at(-1)).toMatchObject({ type: 'end', copyText: 'note' });
  });

  it('keeps error cards out of the fold and out of the final answer', () => {
    const failure: AssistantItem = { kind: 'assistant', id: 'err', createdAt: 6, text: 'boom', error: true };
    const rows = buildRows([user('u'), thinking('t', true), tool('tool:1', 'error'), failure, end('e')], 'idle');
    expect(rows.map((row) => row.type)).toEqual(['user', 'process', 'error', 'end']);
    expect(rows[2]).toMatchObject({ type: 'error', item: { text: 'boom' }, user: { id: 'u' } });
    // Copy only the final answer and never substitute an error for a missing reply.
    expect(rows.at(-1)).toMatchObject({ type: 'end', copyText: '' });
  });

  it('refreshes the retry target when the optimistic user is confirmed', () => {
    const optimistic = user('u');
    const confirmed = { ...optimistic, messageId: 'server-id', text: 'confirmed' };
    const failure: AssistantItem = { ...assistant('err', 'failed'), error: true };
    const before = buildRows([optimistic, failure], 'idle')[1];
    const after = buildRows([confirmed, failure], 'idle')[1];
    expect(after).not.toBe(before);
    expect(after?.type === 'error' && after.user).toBe(confirmed);
    expect(buildRows([confirmed, failure], 'idle')[1]).toBe(after);
  });

  it('renders an error after the answer when the turn failed at the end', () => {
    const failure: AssistantItem = { kind: 'assistant', id: 'err', createdAt: 6, text: 'boom', error: true };
    const rows = buildRows([user('u'), assistant('a', 'answer'), failure, end('e')], 'idle');
    expect(rows.map((row) => row.type)).toEqual(['user', 'text', 'error', 'end']);
    expect(rows.at(-1)).toMatchObject({ type: 'end', copyText: 'answer', selectIds: ['a'] });
  });

  it('groups consecutive tools inside the fold', () => {
    const parts = processParts([thinking('t', true), tool('tool:1', 'done'), tool('tool:2', 'done'), assistant('a', 'x'), tool('tool:3', 'done')]);
    expect(parts.map((part) => part.type === 'tools' ? part.items.map((item) => item.id) : part.key))
      .toEqual(['t', ['tool:1', 'tool:2'], 'a', ['tool:3']]);
  });
});
