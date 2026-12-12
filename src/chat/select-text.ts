import { router } from 'expo-router';

import { useApp } from '@/store/app';
import type { SelectTextDraft } from '@/types';

export { selectTextSource, type SelectTextSource } from './select-text-source';

/** 打开选择文本页；长文本只通过 id 中转，不进 URL 参数。 */
export function openSelectText(conversationId: string | undefined, itemIds: readonly string[]): void {
  if (!conversationId || itemIds.length === 0) return;
  router.push({ pathname: '/select-text', params: { conversationId, itemId: itemIds.join(',') } });
}

/** 打开选择文本页显示一段临时文本（代码块：等宽字体）。同样不进 URL 参数。 */
export function openSelectTextDraft(draft: SelectTextDraft): void {
  useApp.getState().setSelectTextDraft(draft);
  router.push({ pathname: '/select-text', params: { draft: '1' } });
}
