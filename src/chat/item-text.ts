import type { Conversation } from '@/types';

/** Selectable text for user messages, assistant messages and reasoning. Empty for other items. */
export function itemText(conversation: Conversation | undefined, itemIds: readonly string[]): string {
  if (!conversation || itemIds.length === 0) return '';
  const wanted = new Set(itemIds);
  return conversation.items
    .filter((item) => wanted.has(item.id))
    .map((item) => (item.kind === 'user' || item.kind === 'assistant' || item.kind === 'thinking' ? item.text : ''))
    .filter(Boolean)
    .join('\n\n');
}

/** Split comma-separated route IDs. */
export function parseItemIds(value: string | undefined): string[] {
  if (!value) return [];
  return value.split(',').map((id) => id.trim()).filter(Boolean);
}
