import { router } from 'expo-router';

/** 打开选择文本页；长文本只通过 id 中转，不进 URL 参数。 */
export function openSelectText(conversationId: string | undefined, itemIds: readonly string[]): void {
  if (!conversationId || itemIds.length === 0) return;
  router.push({ pathname: '/select-text', params: { conversationId, itemId: itemIds.join(',') } });
}
