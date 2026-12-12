import { describe, expect, it } from 'vitest';

import type { Conversation } from '@/types';
import { itemText, parseItemIds } from './item-text';

const conversation: Conversation = {
  id: 'c1',
  hostId: 'h1',
  workspaceId: 'w1',
  title: 'Conversation',
  config: { provider: 'p', modelId: 'm', thinkingId: '', modeId: '' },
  updatedAt: 0,
  status: 'idle',
  items: [
    { kind: 'user', id: 'u1', createdAt: 1, text: 'question' },
    { kind: 'thinking', id: 't1', createdAt: 2, text: 'pondering', done: true },
    { kind: 'assistant', id: 'a1', createdAt: 3, text: 'first answer' },
    { kind: 'assistant', id: 'a2', createdAt: 4, text: 'second answer' },
    { kind: 'tool', id: 'tool-1', createdAt: 5, tool: 'shell', title: { text: 'pwd' }, status: 'done' },
  ],
};

describe('item text lookup', () => {
  it('joins the requested rows in timeline order', () => {
    expect(itemText(conversation, ['a2', 'a1'])).toBe('first answer\n\nsecond answer');
    expect(itemText(conversation, ['u1'])).toBe('question');
    expect(itemText(conversation, ['t1'])).toBe('pondering');
  });

  it('ignores rows without selectable text and unknown ids', () => {
    expect(itemText(conversation, ['tool-1'])).toBe('');
    expect(itemText(conversation, ['missing'])).toBe('');
    expect(itemText(undefined, ['u1'])).toBe('');
  });

  it('splits the comma separated route parameter', () => {
    expect(parseItemIds('a1,a2')).toEqual(['a1', 'a2']);
    expect(parseItemIds(' a1 , ,a2 ')).toEqual(['a1', 'a2']);
    expect(parseItemIds(undefined)).toEqual([]);
    expect(parseItemIds('')).toEqual([]);
  });
});
