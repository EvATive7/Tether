import type { Conversation } from '@/types';

/** 可整体框选的条目文本（用户 / 助手消息与思考）；其它条目返回空串。 */
export function itemText(conversation: Conversation | undefined, itemIds: readonly string[]): string {
  if (!conversation || itemIds.length === 0) return '';
  const wanted = new Set(itemIds);
  return conversation.items
    .filter((item) => wanted.has(item.id))
    .map((item) => (item.kind === 'user' || item.kind === 'assistant' || item.kind === 'thinking' ? item.text : ''))
    .filter(Boolean)
    .join('\n\n');
}

/** 以逗号分隔的 id 列表（路由参数）拆成数组。 */
export function parseItemIds(value: string | undefined): string[] {
  if (!value) return [];
  return value.split(',').map((id) => id.trim()).filter(Boolean);
}
