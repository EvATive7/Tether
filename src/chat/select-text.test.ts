import { describe, expect, it } from 'vitest';

import { selectTextSource } from './select-text-source';
import type { Conversation } from '@/types';

const conversation: Conversation = {
  id: 'c1',
  hostId: 'h1',
  workspaceId: 'w1',
  title: 't',
  config: { provider: 'p', modelId: 'm', thinkingId: '', modeId: '' },
  updatedAt: 0,
  status: 'idle',
  items: [
    { kind: 'user', id: 'u1', createdAt: 1, text: 'hello' },
    { kind: 'assistant', id: 'a1', createdAt: 2, text: 'first' },
    { kind: 'tool', id: 'tool:1', createdAt: 3, tool: 'shell', title: { text: 'x' }, status: 'done' },
    { kind: 'assistant', id: 'a2', createdAt: 4, text: 'second' },
  ],
};

describe('select text sources', () => {
  it('prefers the transient draft over the conversation items', () => {
    expect(selectTextSource({ draft: { text: 'const a = 1;', mono: true }, conversation, itemIds: ['a1'] }))
      .toEqual({ text: 'const a = 1;', mono: true });
  });

  it('reads the conversation items when there is no draft', () => {
    expect(selectTextSource({ draft: null, conversation, itemIds: ['a1', 'a2', 'tool:1'] }))
      .toEqual({ text: 'first\n\nsecond', mono: false });
  });

  it('renders nothing without a conversation or items', () => {
    expect(selectTextSource({ draft: null, conversation: undefined, itemIds: ['a1'] })).toEqual({ text: '', mono: false });
    expect(selectTextSource({ draft: null, conversation, itemIds: [] })).toEqual({ text: '', mono: false });
  });
});
