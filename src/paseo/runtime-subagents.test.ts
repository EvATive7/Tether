import { describe, expect, it, vi } from 'vitest';
import type { SessionOutboundMessage } from '@getpaseo/protocol/messages';

import { mapTimelineItem } from './mappers';
import { RuntimeSubagents } from './runtime-subagents';
import type { MobileDaemonClient } from './sdk';
import { linkedSubagent, subagentCounts, type ProviderChild } from './subagents';
import type { Conversation } from '@/types';

const timestamp = '2026-02-01T12:00:00Z';
const tool: ProviderChild = {
  id: 'task', parentAgentId: 'parent', provider: 'claude', title: 'Review', description: null,
  toolCallId: 'call', status: 'running', createdAt: timestamp, updatedAt: timestamp,
};
type Update = Extract<SessionOutboundMessage, { type: 'agent.provider_subagents.update' }>['payload'];

function harness() {
  const runtime = new RuntimeSubagents();
  let listener!: { snapshot(): void; update(message: SessionOutboundMessage): void };
  const release = vi.fn(async () => {});
  const observeEvents = vi.fn(() => ({
    subscribe: (observer: typeof listener) => {
      listener = observer;
      observer.snapshot();
      return () => {};
    },
    release,
  }));
  const listProviderSubagents = vi.fn(async () => ({ subagents: [tool] }));
  const fetchProviderSubagentTimeline = vi.fn(async () => ({
    rows: [{ item: { type: 'assistant_message', text: 'First' }, seq: 1, timestamp }],
    provider: 'claude', epoch: 'epoch', hasOlder: true, hasNewer: false, window: { minSeq: 1, maxSeq: 1 },
  }));
  const client = { observeEvents, listProviderSubagents, fetchProviderSubagentTimeline } as unknown as MobileDaemonClient;
  runtime.watch(client, 'parent');
  return {
    runtime, state: runtime.store.getState, observeEvents, release, listProviderSubagents, fetchProviderSubagentTimeline,
    emit: (payload: Update) => listener.update({ type: 'agent.provider_subagents.update', payload }),
    reconnect: () => listener.snapshot(),
  };
}

describe('provider subagents', () => {
  it('counts both sources and links only sub_agent calls with a matching toolCallId', () => {
    const children = [{ status: 'running' }, { status: 'idle', childStatus: 'closed' }] as Conversation[];
    expect(subagentCounts(children, [tool, { ...tool, id: 'second', status: 'failed' }])).toEqual({ total: 4, running: 2 });
    expect(subagentCounts([], [])).toBeNull();
    const row = mapTimelineItem({ type: 'tool_call', callId: 'call', name: 'Task', status: 'completed', error: null,
      detail: { type: 'sub_agent', description: 'Review' } }, timestamp, 'e', 1);
    if (row?.kind !== 'tool') throw new Error('expected tool');
    expect(linkedSubagent(row, [tool])).toBe(tool);
    expect(linkedSubagent({ ...row, callId: 'other' }, [tool])).toBeUndefined();
    expect(linkedSubagent({ ...row, subagent: false }, [tool])).toBeUndefined();
  });

  it('applies list and feed updates in parent scope, including races and reconnects', async () => {
    const h = harness();
    expect(h.observeEvents).toHaveBeenCalledWith(['agent.provider_subagents.update']);
    expect(h.listProviderSubagents).toHaveBeenCalledWith('parent');
    h.emit({ kind: 'upsert', subagent: { ...tool, status: 'completed' } });
    await Promise.resolve();
    h.emit({ kind: 'upsert', subagent: { ...tool, parentAgentId: 'other' } });
    expect(h.state().tools).toEqual([{ ...tool, status: 'completed' }]);
    h.emit({ kind: 'remove', parentAgentId: 'parent', subagentId: tool.id });
    expect(h.state().tools).toEqual([]);
    h.reconnect();
    await Promise.resolve();
    expect(h.state().tools).toEqual([tool]);
    h.reconnect();
    h.runtime.stop();
    await Promise.resolve();
    expect(h.release).toHaveBeenCalledOnce();
    expect(h.state().tools).toEqual([]);
  });

  it('replays live rows after history, drops duplicates and ignores pages after closing', async () => {
    const h = harness();
    const close = h.runtime.openTimeline('parent', tool.id)!;
    const chunk = { kind: 'timeline', parentAgentId: 'parent', subagentId: tool.id, provider: 'claude', seq: 2,
      timestamp, epoch: 'epoch', item: { type: 'user_message', text: 'Second' } } as const;
    h.emit(chunk);
    await Promise.resolve();
    h.emit(chunk);
    expect(h.state().timeline?.items).toMatchObject([{ text: 'First' }, { text: 'Second' }]);
    const loading = h.runtime.loadOlder();
    expect(h.fetchProviderSubagentTimeline).toHaveBeenLastCalledWith('parent', tool.id,
      expect.objectContaining({ direction: 'before', cursor: { epoch: 'epoch', seq: 1 } }));
    close();
    await loading;
    expect(h.state().timeline).toBeUndefined();
    h.runtime.stop();
  });
});
