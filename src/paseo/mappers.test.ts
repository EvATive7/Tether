import { describe, expect, it } from 'vitest';
import { compactProviderSnapshot, expandProviderSnapshot } from '@getpaseo/protocol/provider-snapshot-codec';
import { isVisibleAgent, mapAgentConversation, mapProviders, mapTimelineItem, mergeTimelineItems } from './mappers';
import { mergeTimelinePage } from './timeline-sync';
import type { ToolSection, UserItem } from '@/types';

describe('Paseo data mappers', () => {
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
        input: [{ value: { text: 'value' } }],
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
        input: [{ value: { key: 'tool.unsupported' } }],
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
