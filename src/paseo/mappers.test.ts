import { describe, expect, it } from 'vitest';
import { isVisibleAgent, mapTimelineItem, mergeTimelineItems } from './mappers';
import type { UserItem } from '@/types';

describe('Paseo data mappers', () => {
  it('hides background and delegated agents while keeping workspace roots', () => {
    const base = {
      workspaceId: 'workspace-1',
      archivedAt: null,
      background: false,
      internal: false,
      labels: {},
    };
    expect(isVisibleAgent({ ...base, id: 'root' } as never, 'workspace-1')).toBe(true);
    expect(isVisibleAgent({ ...base, id: 'background', background: true } as never, 'workspace-1')).toBe(false);
    expect(isVisibleAgent({ ...base, id: 'child', labels: { 'paseo.parent-agent-id': 'root' } } as never, 'workspace-1')).toBe(false);
  });

  it('maps server confirmation onto the optimistic user item without changing its identity', () => {
    const optimistic: UserItem = {
      kind: 'user',
      id: 'client-message-1',
      clientMessageId: 'client-message-1',
      createdAt: 100,
      text: 'hello',
    };
    const confirmed = mapTimelineItem(
      { type: 'user_message', text: 'hello', messageId: 'server-message-1', clientMessageId: 'client-message-1' },
      '1970-01-01T00:00:00.200Z',
      'epoch-1',
      2,
    )!;

    const merged = mergeTimelineItems([optimistic], [confirmed], 'after');

    expect(merged).toHaveLength(1);
    expect(merged[0]).toMatchObject({ id: 'client-message-1', createdAt: 100, messageId: 'server-message-1' });
  });

  it('keeps historical item references when an identical page is merged', () => {
    const item = mapTimelineItem(
      { type: 'assistant_message', text: 'answer', messageId: 'message-1' },
      '1970-01-01T00:00:00.200Z',
      'epoch-1',
      2,
    )!;
    const merged = mergeTimelineItems([item], [item], 'after');
    expect(merged[0]).toBe(item);
  });

  it('maps reasoning and tool events into the existing timeline model', () => {
    const reasoning = mapTimelineItem({ type: 'reasoning', text: 'thinking' }, '1970-01-01T00:00:00.200Z', 'epoch', 1)!;
    const tool = mapTimelineItem({
      type: 'tool_call',
      callId: 'call-1',
      name: 'shell',
      detail: { type: 'shell', command: 'pwd', output: '/tmp' },
      status: 'completed',
      error: null,
    }, '1970-01-01T00:00:00.300Z', 'epoch', 2)!;
    expect(reasoning.kind).toBe('thinking');
    expect(tool).toMatchObject({ kind: 'tool', id: 'tool:call-1', status: 'done' });
  });
});
