import { describe, expect, it } from 'vitest';
import { isVisibleAgent, mapProviders, mapTimelineItem, mergeTimelineItems } from './mappers';
import type { UserItem } from '@/types';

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

  it('presents each tool detail as readable fields instead of raw JSON', () => {
    const cases = [
      { detail: { type: 'shell' as const, command: 'pwd', cwd: '/tmp', output: '/tmp' }, title: '运行 pwd', input: '目录：/tmp\n$ pwd', output: '/tmp' },
      { detail: { type: 'read' as const, filePath: '/tmp/a.ts', content: 'hello' }, title: '读取 /tmp/a.ts', output: 'hello' },
      { detail: { type: 'edit' as const, filePath: '/tmp/a.ts', unifiedDiff: '@@ diff' }, title: '编辑 /tmp/a.ts', input: '@@ diff' },
      { detail: { type: 'write' as const, filePath: '/tmp/b.ts', content: 'value' }, title: '写入 /tmp/b.ts', input: 'value' },
      { detail: { type: 'search' as const, query: 'needle', content: 'match' }, title: '搜索 needle', output: 'match' },
      { detail: { type: 'fetch' as const, url: 'https://example.test', result: 'page' }, title: '获取 https://example.test', output: 'page' },
      { detail: { type: 'plan' as const, text: 'step' }, title: '更新计划', input: 'step' },
      { detail: { type: 'sub_agent' as const, description: 'review', log: 'done' }, title: 'review', output: 'done' },
      { detail: { type: 'worktree_setup' as const, worktreePath: '/worktree', branchName: 'feature', log: 'ready', commands: [] }, title: '准备工作树 feature', input: '/worktree', output: 'ready' },
      { detail: { type: 'plain_text' as const, label: '通知', text: '文本' }, title: '通知', input: '文本' },
      { detail: { type: 'unknown' as const, input: { secret: 'raw' }, output: { secret: 'raw' } }, title: 'tool', input: '此 Provider 返回了当前客户端尚不支持展示的工具输入。' },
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
});
