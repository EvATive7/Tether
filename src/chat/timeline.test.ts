import { describe, expect, it } from 'vitest';

import { buildRows } from './timeline';
import type { AssistantItem, ThinkingItem, ToolItem, TurnEndItem, UserItem } from '@/types';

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

  it('renders a turn end row with the turn text for copying', () => {
    const rows = buildRows([user('u'), assistant('a', 'answer'), end('e')], 'idle');
    const last = rows.at(-1);
    expect(last).toMatchObject({ type: 'end', copyText: 'answer' });
  });
});
