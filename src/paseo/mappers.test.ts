import { describe, expect, it } from 'vitest';
import { compactProviderSnapshot, expandProviderSnapshot } from '@getpaseo/protocol/provider-snapshot-codec';
import { isVisibleAgent, mapAgentConversation, mapAgentError, mapPermissionItem, mapProfiles, mapProviders, mapTimelineItem, mapWorkspace, mergeTimelineItems } from './mappers';
import { mergeTimelinePage } from './timeline-sync';
import type { ToolItem, ToolSection, UserItem } from '@/types';

describe('mapWorkspace', () => {
  it.each([{ pinnedAt: '2025-01-01T00:00:00Z' }, { pinnedAt: null }, {}])('maps pin metadata %j', (pin) => {
    const workspace = { id: 'w', name: 'Project', projectRootPath: '/project', ...pin } as Parameters<typeof mapWorkspace>[1];
    expect(mapWorkspace('h', workspace).pinnedAt).toBe(pin.pinnedAt);
  });
});

describe('mapProfiles', () => {
  const base = { id: 'p1', name: 'Review', provider: 'claude' };

  it('maps only launch fields, folding legacy features into options with explicit options taking precedence', () => {
    expect(mapProfiles([{
      ...base, icon: 'star', color: 'red', notes: 'private', extra: 'ignored', model: 'm', modeId: 'plan',
      thinkingOptionId: 'high', featureValues: { old: true, speed: 1 }, options: { speed: 2 }, systemPrompt: 'Review changes',
    }])).toEqual([{
      ...base, modelId: 'm', modeId: 'plan', thinkingId: 'high',
      launch: { options: { old: true, speed: 2 }, systemPrompt: 'Review changes' },
    }]);
  });

  it('accepts missing fields and legacy options alone', () => {
    expect(mapProfiles()).toEqual([]);
    expect(mapProfiles([base])).toEqual([base]);
    expect(mapProfiles([{ ...base, featureValues: { speed: 1 } }])[0].launch).toEqual({ options: { speed: 1 } });
  });
});

describe('Paseo data mappers', () => {
  it('keeps plugin SVGs through compact snapshots and drops oversized icons', () => {
    const iconSvg = '<svg viewBox="0 0 8 8"><path d="M0 0h8v8Z"/></svg>';
    const entry = { provider: 'plugin', status: 'ready' as const, enabled: true, models: [{ id: 'm', label: 'M', provider: 'plugin' }] };
    const snapshot = compactProviderSnapshot([{ ...entry, iconSvg }, { ...entry, iconSvg: 'x'.repeat(32769) }]);
    const providers = mapProviders({ entries: expandProviderSnapshot(snapshot) });
    expect(providers[0].iconSvg).toBe(iconSvg);
    expect(providers[1].iconSvg).toBeUndefined();
  });

  it('uses protocol defaults for each model and provider modes', () => {
    const providers = mapProviders({ entries: [{
      provider: 'provider-1',
      status: 'ready',
      enabled: true,
      label: 'Provider',
      defaultModeId: 'plan',
      models: [{
        provider: 'provider-1',
        id: 'model-1',
        label: 'Model',
        thinkingOptions: [
          { id: 'low', label: 'Low' },
          { id: 'high', label: 'High', isDefault: true },
        ],
        defaultThinkingOptionId: 'high',
      }, {
        provider: 'provider-1',
        id: 'model-2',
        label: 'Second model',
        thinkingOptions: [{ id: 'other-only', label: 'Other' }],
      }],
      modes: [{ id: 'default', label: 'Default' }, { id: 'plan', label: 'Plan' }],
    }] });
    expect(providers[0]).toMatchObject({
      defaultModeId: 'plan',
      defaultThinkingByModel: { 'model-1': 'high' },
    });
  });

  it('maps a compact daemon provider snapshot once the SDK expands it', () => {
    // daemon 0.20.2 answers providers.snapshot with `entries: []` plus a compact body; the SDK expands it
    // into entries (unless `providerSnapshots: 'wire'` is set). Guard that the expanded form maps to providers.
    const compact = compactProviderSnapshot([{
      provider: 'claude',
      status: 'ready',
      enabled: true,
      label: 'Claude',
      defaultModeId: 'auto',
      models: [{
        provider: 'claude',
        id: 'claude-opus-5-5',
        label: 'Opus 5.5',
        isDefault: true,
        thinkingOptions: [{ id: 'think', label: 'Think', isDefault: true }],
      }],
      modes: [{ id: 'auto', label: 'Auto' }],
    } as never]);
    const providers = mapProviders({ entries: expandProviderSnapshot(compact) });
    expect(providers).toHaveLength(1);
    expect(providers[0]).toMatchObject({
      id: 'claude',
      name: 'Claude',
      models: [{ id: 'claude-opus-5-5', name: 'Opus 5.5' }],
      thinking: [{ id: 'think', name: 'Think' }],
      defaultThinkingByModel: { 'claude-opus-5-5': 'think' },
    });
  });

  it('appends live assistant chunks that share a messageId into one streaming row', () => {
    const chunk = (text: string, seq: number) => ({
      kind: 'assistant' as const,
      id: 'message-1',
      messageId: 'message-1',
      createdAt: 1,
      text,
      streaming: true,
      seqRange: { epoch: 'epoch-1', start: seq, end: seq },
    });
    let items = mergeTimelineItems([{
      kind: 'user', id: 'user-1', createdAt: 0, text: 'hi',
    }], [chunk('Hel', 1)], 'after', { live: true });
    items = mergeTimelineItems(items, [chunk('lo', 2)], 'after', { live: true });

    expect(items).toHaveLength(2);
    expect(items[1]).toMatchObject({ kind: 'assistant', text: 'Hello', streaming: true });
    expect(items[1]).toHaveProperty('id', 'message-1');
    expect((items[1] as { seqRange?: { start: number; end: number } }).seqRange).toMatchObject({ start: 1, end: 2 });
  });

  it('keeps text segments around a tool distinct across live and projected merges', () => {
    const stamp = '2025-01-02T00:00:00Z';
    const assistant = (text: string, seq: number, live = true, end = seq) => mapTimelineItem(
      { type: 'assistant_message', text, messageId: 'shared' }, stamp, 'e', seq, { live, seqEnd: end, turnId: 't' },
    )!;
    const tool = mapTimelineItem({ type: 'tool_call', callId: 'call', name: 'shell', status: 'completed', error: null,
      detail: { type: 'shell', command: 'pwd' } }, stamp, 'e', 3, { turnId: 't' })!;
    const live = mergeTimelineItems([], [assistant('planning ', 1), assistant('work', 2), tool,
      assistant('final ', 4), assistant('answer', 5)], 'after', { live: true });
    expect(new Set(live.map((item) => item.id)).size).toBe(3);
    expect(live).toMatchObject([{ text: 'planning work' }, { kind: 'tool' }, { text: 'final answer' }]);
    const page = [assistant('planning work', 1, false, 2), tool, assistant('final answer', 4, false, 5)];
    const merged = mergeTimelineItems(live, page, 'after');
    expect(merged.map((item) => item.id)).toEqual(live.map((item) => item.id));
    expect(merged).toMatchObject([{ text: 'planning work' }, { kind: 'tool' }, { text: 'final answer' }]);
    expect(mergeTimelineItems(merged, [assistant('answer', 5)], 'after', { live: true })).toEqual(merged);
  });

  it('uses unbounded ranges to align a long stream and ignores stale thinking chunks', () => {
    const stamp = '2025-01-02T00:00:00Z';
    const reasoning = (text: string, seq: number, live = true, end = seq) => mapTimelineItem(
      { type: 'reasoning', text }, stamp, 'e', seq, { live, seqEnd: end, turnId: 't' },
    )!;
    const chunks = Array.from({ length: 80 }, (_, at) => reasoning('x', at + 2));
    const live = mergeTimelineItems([], chunks, 'after', { live: true });
    expect(live).toMatchObject([{ text: 'x'.repeat(80), done: false, seqRange: { start: 2, end: 81 } }]);
    const projected = reasoning('x'.repeat(81), 1, false, 81);
    const merged = mergeTimelineItems(live, [projected], 'after');
    expect(merged).toMatchObject([{ id: live[0]?.id, text: 'x'.repeat(81), done: true, seqRange: { start: 1, end: 81 } }]);
    expect(mergeTimelineItems(merged, [reasoning('stale', 66)], 'after', { live: true })[0]).toBe(merged[0]);
  });

  it('scopes tool calls by turn and provider and does not roll back a terminal state', () => {
    const stamp = '2025-01-02T00:00:00Z';
    const base = { type: 'tool_call' as const, callId: 'reused', name: 'shell', error: null };
    const done = mapTimelineItem({ ...base, status: 'completed', detail: { type: 'shell', command: 'pwd', output: '/a' } },
      stamp, 'e', 3, { turnId: 't1', provider: 'p1' })!;
    const old = mapTimelineItem({ ...base, status: 'running', detail: { type: 'shell', command: 'pwd' } },
      '2025-01-01T00:00:00Z', 'e', 2, { turnId: 't1', provider: 'p1' })!;
    const canceled = mapTimelineItem({ ...base, status: 'canceled', detail: { type: 'shell', command: 'pwd' } },
      stamp, 'e', 4, { turnId: 't1', provider: 'p2' })!;
    const nextTurn = mapTimelineItem({ ...base, status: 'running', detail: { type: 'shell', command: 'pwd' } },
      stamp, 'e', 5, { turnId: 't2', provider: 'p1' })!;
    expect(mergeTimelineItems([done], [old], 'after', { live: true })[0]).toBe(done);
    const distinct = mergeTimelineItems([done], [canceled, nextTurn], 'after', { live: true });
    expect(new Set(distinct.map((item) => item.id)).size).toBe(3);
    expect(distinct).toMatchObject([{ status: 'done', finishedAt: Date.parse(stamp), output: [{ value: { text: '/a' } }] },
      { status: 'canceled' }, { status: 'running' }]);
  });

  it('settles permissions missing from a snapshot in place without assuming the decision', () => {
    const missing = mapPermissionItem({ id: 'missing', provider: 'pi', name: 'tool', kind: 'tool' }, 3);
    const waiting = { id: 'waiting', provider: 'pi', name: 'tool', kind: 'tool' } as const;
    const answer = mapTimelineItem({ type: 'assistant_message', text: 'answer' }, '2025-01-02T00:00:00Z', 'e', 1)!;
    const snapshot = { id: 'agent', provider: 'pi', pendingPermissions: [waiting], updatedAt: '2025-01-02T00:00:00Z' } as Parameters<typeof mapAgentConversation>[2];
    const conversation = mapAgentConversation('host', 'workspace', snapshot, undefined, [missing, answer, mapPermissionItem(waiting, 4)]);
    expect(conversation.items).toMatchObject([{ id: 'permission:missing', status: 'resolved' }, { text: 'answer' },
      { id: 'permission:waiting', status: 'pending' }]);
    const settled = mapAgentConversation('host', 'workspace', { ...snapshot, pendingPermissions: [] }, undefined, conversation.items);
    expect(settled.items.at(-1)).toMatchObject({ status: 'resolved' });
  });

  it('does not adopt the live compaction when merging a before page', () => {
    const stamp = '2025-01-02T00:00:00Z';
    const old = mapTimelineItem({ type: 'compaction', status: 'completed' }, stamp, 'e', 1)!;
    const open = mapTimelineItem({ type: 'compaction', status: 'loading' }, stamp, 'e', 20)!;
    expect(mergeTimelineItems([open], [old], 'before')).toEqual([old, open]);
  });

  it('keeps appending after an optimistic user message when a messageId is present', () => {
    const assistant = {
      kind: 'assistant' as const,
      id: 'message-1',
      messageId: 'message-1',
      createdAt: 1,
      text: 'partial',
      streaming: true,
    };
    const optimistic = { kind: 'user' as const, id: 'local-1', createdAt: 2, text: 'next', sendStatus: 'sending' as const };
    const items = mergeTimelineItems([assistant, optimistic], [{
      ...assistant,
      text: ' more',
      seqRange: { epoch: 'epoch-1', start: 5, end: 5 },
    }], 'after', { live: true });

    expect(items).toHaveLength(2);
    expect(items[0]).toMatchObject({ text: 'partial more', streaming: true });
    expect(items[1]).toBe(optimistic);
  });

  it('appends idless chunks to the previous assistant when the tail is a user message', () => {
    const assistant = { kind: 'assistant' as const, id: 'epoch-1:1', createdAt: 1, text: 'a', streaming: true };
    const queued = { kind: 'user' as const, id: 'local-2', createdAt: 2, text: 'queued', sendStatus: 'sending' as const };
    const items = mergeTimelineItems([assistant, queued], [{
      kind: 'assistant' as const,
      id: 'epoch-1:4',
      createdAt: 3,
      text: 'b',
      streaming: true,
    }], 'after', { live: true });

    expect(items).toHaveLength(2);
    expect(items[0]).toMatchObject({ id: 'epoch-1:1', text: 'ab' });
  });

  it('coalesces reasoning chunks into a single thinking row and finalizes it on the page merge', () => {
    const reasoning = (text: string, seq: number) => ({
      kind: 'thinking' as const,
      id: `epoch-1:${seq}`,
      createdAt: seq,
      text,
      done: false,
      turnId: 'turn-1',
      seqRange: { epoch: 'epoch-1', start: seq, end: seq },
    });
    let items = mergeTimelineItems([], [reasoning('thin', 1)], 'after', { live: true });
    items = mergeTimelineItems(items, [reasoning('king', 2)], 'after', { live: true });
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ kind: 'thinking', text: 'thinking', done: false });

    const page = mergeTimelinePage([], undefined, {
      epoch: 'epoch-1',
      entries: [{
        item: { type: 'reasoning', text: 'thinking' },
        timestamp: '1970-01-01T00:00:05.000Z',
        seqStart: 1,
        seqEnd: 3,
        turnId: 'turn-1',
        sourceSeqRanges: [{ startSeq: 1, endSeq: 3 }],
      }],
      window: { minSeq: 1, maxSeq: 3 },
      hasOlder: false,
      hasNewer: false,
    }, 'after');
    const merged = mergeTimelineItems(items, page.items, 'after');
    expect(merged.filter((item) => item.kind === 'thinking')).toHaveLength(1);
    expect(merged[0]).toMatchObject({ kind: 'thinking', text: 'thinking', done: true });
  });

  it('finishes a live thinking block as soon as the next timeline item lands', () => {
    const thinking = (text: string, seq: number) => ({
      kind: 'thinking' as const,
      id: `epoch-1:${seq}`,
      createdAt: seq * 1000,
      text,
      done: false,
      turnId: 'turn-1',
      seqRange: { epoch: 'epoch-1', start: seq, end: seq },
    });
    const tool: ToolItem = {
      kind: 'tool',
      id: 'tool:call-1',
      createdAt: 4000,
      tool: 'shell',
      title: { text: 'ls' },
      status: 'running',
      seqRange: { epoch: 'epoch-1', start: 4, end: 4 },
    };
    let items = mergeTimelineItems([], [thinking('first', 1)], 'after', { live: true });
    items = mergeTimelineItems(items, [tool], 'after', { live: true });
    expect(items[0]).toMatchObject({ kind: 'thinking', done: true, durationMs: 3000 });

    // A second reasoning block after the tool starts its own row; the first stays finished.
    items = mergeTimelineItems(items, [thinking('second', 5)], 'after', { live: true });
    expect(items.filter((item) => item.kind === 'thinking')).toHaveLength(2);
    expect(items.at(-1)).toMatchObject({ kind: 'thinking', text: 'second', done: false });
    items = mergeTimelineItems(items, [{
      kind: 'assistant',
      id: 'message-1',
      createdAt: 7000,
      text: 'done',
      messageId: 'message-1',
      streaming: true,
      seqRange: { epoch: 'epoch-1', start: 7, end: 7 },
    }], 'after', { live: true });
    expect(items.at(-2)).toMatchObject({ kind: 'thinking', text: 'second', done: true, durationMs: 2000 });
  });

  it('aligns a projected page row with a live aggregate by seq range instead of duplicating it', () => {
    const live = {
      kind: 'thinking' as const,
      id: 'epoch-1:4',
      createdAt: 4,
      text: 'partial thought',
      done: false,
      turnId: 'turn-1',
      seqRange: { epoch: 'epoch-1', start: 4, end: 6 },
    };
    const projected = {
      kind: 'thinking' as const,
      id: 'epoch-1:2',
      createdAt: 2,
      text: 'partial thought continued',
      done: true,
      turnId: 'turn-1',
      seqRange: { epoch: 'epoch-1', start: 2, end: 8 },
    };
    const merged = mergeTimelineItems([live], [projected], 'after');
    expect(merged).toHaveLength(1);
    expect(merged[0]).toMatchObject({ id: 'epoch-1:4', text: 'partial thought continued', done: true });
  });

  it('clears streaming once a non-assistant row lands after the assistant', () => {
    const assistant = {
      kind: 'assistant' as const,
      id: 'm-1',
      messageId: 'm-1',
      createdAt: 1,
      text: 'answer',
      streaming: true,
    };
    const items = mergeTimelineItems([assistant], [{
      kind: 'tool' as const,
      id: 'tool:1',
      createdAt: 2,
      tool: 'shell' as const,
      title: { text: 'run' },
      status: 'running' as const,
    }], 'after', { live: true });
    expect(items[0]).toMatchObject({ streaming: false });
    expect(items[1]?.kind).toBe('tool');
  });

  it('truncates large tool input and output and flags the row', () => {
    const huge = 'x'.repeat(9000);
    const mapped = mapTimelineItem({
      type: 'tool_call',
      callId: 'call-big',
      name: 'shell',
      detail: { type: 'shell', command: 'cat big.txt', output: huge },
      status: 'completed',
      error: null,
    }, '1970-01-01T00:00:01.000Z', 'epoch-1', 1)!;
    expect(mapped).toMatchObject({ kind: 'tool', truncated: true });
    const output = (mapped as { output?: ToolSection[] }).output ?? [];
    const raw = output.map((section) => ('text' in section.value ? section.value.text : '')).join('');
    expect(raw.length).toBe(8192);
  });

  it('keeps the local attachment uri when the daemon acknowledges the same image', () => {
    const local = {
      kind: 'user' as const,
      id: 'local-1',
      createdAt: 1,
      text: '',
      sendStatus: 'sending' as const,
      attachments: [{ id: 'img-1', kind: 'image' as const, name: 'a.png', mimeType: 'image/png', size: 10, uri: 'file:///local/a.png' }],
    };
    const remote = {
      kind: 'user' as const,
      id: 'local-1',
      createdAt: 1,
      text: '',
      attachments: [{
        id: 'img-1',
        kind: 'image' as const,
        name: 'a.png',
        mimeType: 'image/png',
        size: 10,
        uploadStatus: 'uploaded' as const,
        uploaded: { id: 'img-1', fileName: 'a.png', mimeType: 'image/png', size: 10, path: '/remote/a.png' },
      }],
    };
    const merged = mergeTimelineItems([local], [remote], 'after');
    expect((merged[0] as { attachments?: { uri?: string; uploaded?: { path: string } }[] }).attachments?.[0])
      .toMatchObject({ uri: 'file:///local/a.png', uploaded: { path: '/remote/a.png' } });
  });

  it('keeps the user item and its attachments reference stable across repeated page merges', () => {
    const local = {
      kind: 'user' as const,
      id: 'local-1',
      createdAt: 1,
      text: 'with image',
      sendStatus: 'sending' as const,
      attachments: [{ id: 'img-1', kind: 'image' as const, name: 'a.png', mimeType: 'image/png', size: 10, uri: 'file:///local/a.png' }],
    };
    const remote = {
      kind: 'user' as const,
      id: 'local-1',
      createdAt: 1,
      text: 'with image',
      attachments: [{
        id: 'img-1',
        kind: 'image' as const,
        name: 'a.png',
        mimeType: 'image/png',
        size: 10,
        uploadStatus: 'uploaded' as const,
        uploaded: { id: 'img-1', fileName: 'a.png', mimeType: 'image/png', size: 10, path: '/remote/a.png' },
      }],
    };

    const first = mergeTimelineItems([local], [remote], 'after');
    const second = mergeTimelineItems(first, [remote], 'after');

    expect(second[0]).toBe(first[0]);
    expect((first[0] as { attachments?: { uri?: string }[] }).attachments?.[0]).toMatchObject({ uri: 'file:///local/a.png' });
  });

  it('merges a 1000-item history with 1000 new rows without quadratic blowup', () => {
    const make = (index: number, text: string) => ({
      kind: 'assistant' as const,
      id: `m-${index}`,
      messageId: `m-${index}`,
      createdAt: index,
      text,
    });
    const existing = Array.from({ length: 1000 }, (_, index) => make(index, `old ${index}`));
    const incoming = Array.from({ length: 1000 }, (_, index) => make(index + 500, `new ${index}`));
    const merged = mergeTimelineItems(existing, incoming, 'after');
    expect(merged).toHaveLength(1500);
    expect(merged[0]).toBe(existing[0]);
  });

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

  it('uses the protocol epoch and seq as the stable ID for projected and live rows', () => {
    const paged = mapTimelineItem({ type: 'reasoning', text: 'one' }, '1970-01-01T00:00:00.200Z', 'epoch', 8)!;
    const live = mapTimelineItem({ type: 'reasoning', text: 'one two' }, '1970-01-01T00:00:00.300Z', 'epoch', 8, { live: true })!;
    expect(paged.id).toBe('epoch:8');
    expect(live.id).toBe(paged.id);
    expect(live).toMatchObject({ kind: 'thinking', done: false });
  });

  it('presents each tool detail as language-neutral readable fields instead of raw JSON', () => {
    const cases = [
      {
        detail: { type: 'shell' as const, command: 'pwd', cwd: '/tmp', output: '/tmp' },
        title: { key: 'tool.title.command', params: { command: 'pwd' } },
        input: [
          { label: { key: 'tool.label.directory' }, value: { text: '/tmp' } },
          { value: { text: '$ pwd' } },
        ],
        output: [{ value: { text: '/tmp' } }],
      },
      {
        detail: { type: 'read' as const, filePath: '/tmp/a.ts', content: 'hello' },
        title: { key: 'tool.title.read', params: { path: '/tmp/a.ts' } },
        output: [{ value: { text: 'hello' } }],
      },
      {
        detail: { type: 'edit' as const, filePath: '/tmp/a.ts', unifiedDiff: '@@ diff' },
        title: { key: 'tool.title.edit', params: { path: '/tmp/a.ts' } },
        input: [{ value: { text: '@@ diff' } }],
      },
      {
        detail: { type: 'write' as const, filePath: '/tmp/b.ts', content: 'value' },
        title: { key: 'tool.title.write', params: { path: '/tmp/b.ts' } },
        // Show a line diff for writes without repeating plain text.
        diff: { lines: [{ kind: 'add', text: 'value', newNo: 1 }], added: 1, removed: 0 },
      },
      {
        detail: { type: 'search' as const, query: 'needle', content: 'match' },
        title: { key: 'tool.title.search', params: { query: 'needle' } },
        output: [{ value: { text: 'match' } }],
      },
      {
        detail: { type: 'fetch' as const, url: 'https://example.test', result: 'page' },
        title: { key: 'tool.title.fetch', params: { url: 'https://example.test' } },
        output: [{ value: { text: 'page' } }],
      },
      {
        detail: { type: 'plan' as const, text: 'step' },
        title: { key: 'tool.title.plan' },
        input: [{ value: { text: 'step' } }],
      },
      {
        detail: { type: 'sub_agent' as const, description: 'review', log: 'done' },
        title: { text: 'review' },
        output: [{ value: { text: 'done' } }],
      },
      {
        detail: { type: 'worktree_setup' as const, worktreePath: '/worktree', branchName: 'feature', log: 'ready', commands: [] },
        title: { key: 'tool.title.worktree', params: { branch: 'feature' } },
        input: [{ value: { text: '/worktree' } }],
        output: [{ value: { text: 'ready' } }],
      },
      {
        detail: { type: 'plain_text' as const, label: 'note', text: 'body' },
        title: { text: 'note' },
        input: [{ value: { text: 'body' } }],
      },
      {
        detail: { type: 'unknown' as const, input: { secret: 'raw' }, output: { secret: 'raw' } },
        title: { text: 'tool' },
        // Show at least formatted JSON input and output for unknown or MCP tools.
        input: [{ value: { text: '{\n  "secret": "raw"\n}' } }],
        output: [{ value: { text: '{\n  "secret": "raw"\n}' } }],
      },
    ];
    for (const [index, entry] of cases.entries()) {
      const { detail, ...expected } = entry;
      const mapped = mapTimelineItem({
        type: 'tool_call',
        callId: `call-${index}`,
        name: 'tool',
        detail,
        status: 'completed',
        error: null,
      }, '1970-01-01T00:00:00.300Z', 'epoch', index)!;
      expect(mapped).toMatchObject(expected);
      expect(JSON.stringify(mapped)).not.toContain('\\"type\\"');
    }
  });

  it('keeps search match counts as a plural key instead of a formatted string', () => {
    const mapped = mapTimelineItem({
      type: 'tool_call',
      callId: 'call-search',
      name: 'grep',
      detail: { type: 'search', query: 'needle', numFiles: 2, numMatches: 5 },
      status: 'completed',
      error: null,
    }, '1970-01-01T00:00:00.300Z', 'epoch', 1)!;
    expect(mapped).toMatchObject({
      kind: 'tool',
      output: [{ value: { key: 'tool.matches', params: { count: 5, files: 2 } } }],
    });
  });

  it('does not expose a daemon-local UploadedImage path as a device URI', () => {
    const mapped = mapTimelineItem({
      type: 'user_message',
      text: 'image',
      images: [{ id: 'image-1', fileName: 'a.png', mimeType: 'image/png', size: 42, path: '/daemon/private/a.png' }],
    }, '1970-01-01T00:00:00.300Z', 'epoch', 2)!;
    expect(mapped.kind).toBe('user');
    if (mapped.kind !== 'user') throw new Error('expected user item');
    expect(mapped.attachments?.[0]).not.toHaveProperty('uri');
    expect(mapped.attachments?.[0]?.uploaded?.path).toBe('/daemon/private/a.png');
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

  it('preserves items array reference when pendingPermissions is empty', () => {
    const items = [{ kind: 'user' as const, id: 'u1', createdAt: 1, text: 'hi' }];
    const conv = mapAgentConversation('h1', 'w1', {
      id: 'a1',
      provider: 'claude',
      model: 'm1',
      status: 'idle',
      updatedAt: '2026-01-01T00:00:00.000Z',
      pendingPermissions: [],
      labels: {},
    } as never, undefined, items);
    expect(conv.items).toBe(items);
  });

  it('carries the agent lastUsage onto the conversation', () => {
    const conv = mapAgentConversation('h1', 'w1', {
      id: 'a1',
      provider: 'claude',
      model: 'm1',
      status: 'idle',
      updatedAt: '2026-01-01T00:00:00.000Z',
      pendingPermissions: [],
      labels: {},
      lastUsage: { contextWindowUsedTokens: 42_000, contextWindowMaxTokens: 200_000, outputTokens: 128 },
    } as never, undefined, []);
    expect(conv.usage).toEqual({ contextWindowUsedTokens: 42_000, contextWindowMaxTokens: 200_000, outputTokens: 128 });
  });

  it('marks timeline error items so they render as an error card', () => {
    const item = mapTimelineItem({ type: 'error', message: 'boom' }, '2026-01-01T00:00:00.000Z', 'epoch', 3)!;
    expect(item).toMatchObject({ kind: 'assistant', text: 'boom', error: true });
    expect(mapTimelineItem({ type: 'notification', level: 'info', message: 'hi' }, '2026-01-01T00:00:00.000Z', 'epoch', 4))
      .toMatchObject({ kind: 'assistant', text: 'hi' });
  });

  it('only reports an agent error for failed or unavailable agents', () => {
    const base = { id: 'a1', provider: 'claude', model: 'm1', updatedAt: '2026-01-01T00:00:00.000Z', pendingPermissions: [], labels: {} };
    expect(mapAgentError({ ...base, status: 'idle' } as never)).toBeUndefined();
    expect(mapAgentError({ ...base, status: 'error', lastError: 'crashed' } as never)).toEqual({ message: 'crashed' });
    expect(mapAgentError({ ...base, status: 'error' } as never)).toEqual({});
    expect(mapAgentError({ ...base, status: 'idle', providerUnavailable: true } as never)).toEqual({ providerUnavailable: true });
  });

  it('preserves mode icon and colorTier and falls back to Paseo manifest visuals', () => {
    const providers = mapProviders({
      entries: [
        {
          provider: 'claude',
          status: 'ready',
          enabled: true,
          models: [{ provider: 'claude', id: 'sonnet', label: 'Sonnet' }],
          modes: [
            { id: 'plan', label: 'Plan Mode' },
            { id: 'custom', label: 'Custom', icon: 'Zap', colorTier: '#123456' },
          ],
        },
      ],
    });
    expect(providers[0]?.modes).toEqual([
      { id: 'plan', name: 'Plan Mode', icon: 'ShieldEllipsis', colorTier: 'planning' },
      { id: 'custom', name: 'Custom', icon: 'Zap', colorTier: '#123456' },
    ]);
  });

  it('matches local attachment by uploaded.id and preserves local uri and dimensions', () => {
    const local = {
      kind: 'user' as const,
      id: 'client-1',
      clientMessageId: 'client-1',
      createdAt: 1,
      text: '',
      sendStatus: 'sent' as const,
      attachments: [{
        id: 'att123',
        kind: 'image' as const,
        name: 'photo.jpg',
        uri: 'file:///local/photo.jpg',
        mimeType: 'image/jpeg',
        size: 100,
        width: 800,
        height: 600,
        uploadStatus: 'uploaded' as const,
        uploaded: { id: 'upload_999', fileName: 'photo.jpg', mimeType: 'image/jpeg', size: 100, path: '/daemon/upload_999/photo.jpg' },
      }],
    };
    const remote = mapTimelineItem({
      type: 'user_message',
      text: '',
      clientMessageId: 'client-1',
      images: [{ id: 'upload_999', fileName: 'photo.jpg', mimeType: 'image/jpeg', size: 100, path: '/daemon/upload_999/photo.jpg' }],
    }, '1970-01-01T00:00:00.001Z', 'epoch', 1)!;
    const merged = mergeTimelineItems([local], [remote], 'after');
    expect((merged[0] as { attachments?: { uri?: string; width?: number; height?: number }[] }).attachments?.[0]).toMatchObject({
      uri: 'file:///local/photo.jpg',
      width: 800,
      height: 600,
    });
  });
});

describe('unknown tools, MCP identity and compaction', () => {
  const toolItem = (detail: unknown, extra: Record<string, unknown> = {}) => mapTimelineItem({
    type: 'tool_call',
    callId: 'call-1',
    name: 'tool',
    detail,
    status: 'completed',
    error: null,
    ...extra,
  } as never, '1970-01-01T00:00:00.300Z', 'epoch', 1);

  it('shows raw JSON input and plain string output for unknown tools', () => {
    const mapped = toolItem({ type: 'unknown', input: { path: '/tmp/a', nested: { n: 1 } }, output: 'done\nok' });
    expect(mapped).toMatchObject({
      kind: 'tool',
      input: [{ value: { text: '{\n  "path": "/tmp/a",\n  "nested": {\n    "n": 1\n  }\n}' } }],
      output: [{ value: { text: 'done\nok' } }],
    });
  });

  it('joins MCP text content blocks instead of dumping JSON', () => {
    const arrayStyle = toolItem({ type: 'unknown', input: null, output: [{ type: 'text', text: 'first' }, { type: 'text', text: 'second' }] });
    expect(arrayStyle).toMatchObject({ output: [{ value: { text: 'first\nsecond' } }] });
    expect(arrayStyle).not.toHaveProperty('input');

    const objectStyle = toolItem({ type: 'unknown', input: { content: [{ type: 'text', text: 'hello' }] }, output: null });
    expect(objectStyle).toMatchObject({ input: [{ value: { text: 'hello' } }] });
    expect(objectStyle).not.toHaveProperty('output');
  });

  it('falls back to the unsupported note when an unknown tool has no payload', () => {
    for (const empty of [{}, [], null, undefined, '']) {
      const mapped = toolItem({ type: 'unknown', input: empty, output: empty });
      expect(mapped).toMatchObject({ input: [{ value: { key: 'tool.unsupported' } }] });
      expect(mapped).not.toHaveProperty('output');
    }
  });

  it('titles an MCP call with server · tool', () => {
    const mapped = toolItem(
      { type: 'unknown', input: { q: 'x' }, output: null },
      { name: 'mcp__github__search', mcp: { server: 'github', tool: 'search' } },
    );
    expect(mapped).toMatchObject({ kind: 'tool', title: { text: 'github · search' } });
  });

  it('maps context compaction onto a lightweight tool row', () => {
    const loading = mapTimelineItem({ type: 'compaction', status: 'loading' }, '1970-01-01T00:00:01.000Z', 'epoch', 7);
    expect(loading).toMatchObject({
      kind: 'tool',
      id: 'epoch:7',
      tool: 'other',
      title: { key: 'tool.title.compacting' },
      status: 'running',
    });

    const done = mapTimelineItem({ type: 'compaction', status: 'completed', trigger: 'auto', preTokens: 1200 }, '1970-01-01T00:00:02.000Z', 'epoch', 8);
    expect(done).toMatchObject({ kind: 'tool', id: 'epoch:8', title: { key: 'tool.title.compacted' }, status: 'done' });
  });

  it('builds a line diff for edit and write tools', () => {
    // Snippets lack file context, so omit line numbers.
    const edit = toolItem({ type: 'edit', filePath: '/tmp/a.ts', oldString: 'a\nb\nc', newString: 'a\nx\nc' });
    expect(edit).toMatchObject({
      diff: {
        added: 1,
        removed: 1,
        lines: [
          { kind: 'ctx', text: 'a' },
          { kind: 'del', text: 'b' },
          { kind: 'add', text: 'x' },
          { kind: 'ctx', text: 'c' },
        ],
      },
    });
    expect(edit).not.toHaveProperty('input');

    // Whole-file writes have real line numbers starting at one.
    const write = toolItem({ type: 'write', filePath: '/tmp/b.ts', content: 'one\ntwo' });
    expect(write).toMatchObject({
      diff: {
        added: 2,
        removed: 0,
        lines: [
          { kind: 'add', text: 'one', newNo: 1 },
          { kind: 'add', text: 'two', newNo: 2 },
        ],
      },
    });
    expect(write).not.toHaveProperty('input');

    const unified = toolItem({
      type: 'edit',
      filePath: '/tmp/c.ts',
      unifiedDiff: '--- a/c.ts\n+++ b/c.ts\n@@ -1,2 +1,2 @@\n keep\n-old\n+new\n',
    });
    expect(unified).toMatchObject({ diff: { added: 1, removed: 1 } });
    expect((unified as ToolItem).diff?.lines).toEqual([
      { kind: 'hunk', text: '@@ -1,2 +1,2 @@' },
      { kind: 'ctx', text: 'keep', oldNo: 1, newNo: 1 },
      { kind: 'del', text: 'old', oldNo: 2 },
      { kind: 'add', text: 'new', newNo: 2 },
    ]);
  });

  it('replaces the open compaction row when the completed row arrives', () => {
    const loading = mapTimelineItem({ type: 'compaction', status: 'loading' }, '1970-01-01T00:00:01.000Z', 'epoch', 7)!;
    const completed = mapTimelineItem(
      { type: 'compaction', status: 'completed', trigger: 'auto', preTokens: 1200 },
      '1970-01-01T00:00:05.000Z',
      'epoch',
      9,
    )!;
    // Loading and completion have different sequences. Completion replaces the active row.
    const merged = mergeTimelineItems([loading], [completed], 'after', { live: true });
    expect(merged).toHaveLength(1);
    expect(merged[0]).toMatchObject({
      kind: 'tool',
      id: loading.id,
      createdAt: loading.createdAt,
      status: 'done',
      title: { key: 'tool.title.compacted' },
      seqRange: { epoch: 'epoch', start: 7, end: 9 },
    });

    // Without a pending row, append completion separately and leave finished rows alone.
    expect(mergeTimelineItems([], [completed], 'after')).toEqual([completed]);
    expect(mergeTimelineItems([completed], [completed], 'after')).toEqual([completed]);
  });

  it('keeps repeated compaction rows apart once the first one is finished', () => {
    const first = mapTimelineItem({ type: 'compaction', status: 'completed' }, '1970-01-01T00:00:01.000Z', 'epoch', 1)!;
    const second = mapTimelineItem({ type: 'compaction', status: 'completed' }, '1970-01-01T00:00:09.000Z', 'epoch', 2)!;
    expect(mergeTimelineItems([first], [second], 'after')).toHaveLength(2);
  });
});

describe('permission requests', () => {
  const request = (input: Record<string, unknown>, extra: Record<string, unknown> = {}) => mapPermissionItem({
    id: 'permission-1',
    provider: 'provider-1',
    name: 'AskUserQuestion',
    kind: 'question',
    title: 'Claude needs your input',
    ...extra,
    input,
  } as never, 1000);

  it('parses Claude-shaped questions', () => {
    const mapped = request({
      questions: [{
        question: 'Which library?',
        header: 'Library',
        options: [{ label: 'zod', description: 'schema validation' }, { label: 'yup' }],
        multiSelect: false,
        allowOther: true,
        placeholder: 'type a name',
      }],
    });
    expect(mapped).toMatchObject({
      kind: 'permission',
      requestKind: 'question',
      questions: [{
        question: 'Which library?',
        header: 'Library',
        options: [{ label: 'zod', description: 'schema validation' }, { label: 'yup' }],
        multiSelect: false,
        allowOther: true,
        allowEmpty: false,
        placeholder: 'type a name',
      }],
    });
  });

  it('parses Codex-shaped questions with an id and extra flags', () => {
    const mapped = request({
      questions: [{
        id: 'q1',
        question: 'Pick targets',
        header: 'Targets',
        options: [{ label: 'ios' }, { label: 'android' }],
        multiSelect: true,
        allowOther: false,
        allowEmpty: true,
      }],
    });
    expect(mapped).toMatchObject({
      questions: [{ header: 'Targets', multiSelect: true, allowEmpty: true, allowOther: false, options: [{ label: 'ios' }, { label: 'android' }] }],
    });
  });

  it('parses a single-question Pi shape without options', () => {
    const mapped = request({ questions: [{ question: 'Proceed?', header: 'Confirm' }] });
    expect(mapped).toMatchObject({ questions: [{ question: 'Proceed?', header: 'Confirm', options: [], multiSelect: false }] });
  });

  it('drops malformed questions and falls back to a plain permission box', () => {
    const mapped = request({ questions: [{ question: 42, header: 'Bad' }, { header: 'NoQuestion' }, 'nope'] });
    expect(mapped).toMatchObject({ kind: 'permission', requestKind: 'question' });
    expect(mapped).not.toHaveProperty('questions');

    expect(request({ questions: 'nope' })).not.toHaveProperty('questions');
    expect(request({})).not.toHaveProperty('questions');
  });

  it('parses actions for plan-mode requests', () => {
    const mapped = request({}, {
      kind: 'plan',
      name: 'ExitPlanMode',
      actions: [
        { id: 'implement', label: 'Implement', behavior: 'allow', variant: 'primary' },
        { id: 'dismiss', label: 'Dismiss', behavior: 'deny', variant: 'danger' },
        { id: 'broken' },
      ],
    });
    expect(mapped).toMatchObject({
      requestKind: 'plan',
      actions: [
        { id: 'implement', label: 'Implement', behavior: 'allow', variant: 'primary' },
        { id: 'dismiss', label: 'Dismiss', behavior: 'deny', variant: 'danger' },
      ],
    });
    expect(mapped).not.toHaveProperty('questions');
  });

  it('carries a question-level dismiss label up to the row', () => {
    const mapped = request({ questions: [{ question: 'Proceed?', header: 'Confirm', dismissLabel: 'Not now' }] });
    expect(mapped).toMatchObject({ dismissLabel: 'Not now' });
  });
});
