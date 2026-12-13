import { router } from 'expo-router';

import { useApp } from '@/store/app';
import type { SelectTextDraft } from '@/types';

export { selectTextSource, type SelectTextSource } from './select-text-source';

/** Open text selection by ID to keep long text out of URLs. */
export function openSelectText(conversationId: string | undefined, itemIds: readonly string[]): void {
  if (!conversationId || itemIds.length === 0) return;
  router.push({ pathname: '/select-text', params: { conversationId, itemId: itemIds.join(',') } });
}

/** Select temporary text without URL parameters. Use monospace for code blocks. */
export function openSelectTextDraft(draft: SelectTextDraft): void {
  useApp.getState().setSelectTextDraft(draft);
  router.push({ pathname: '/select-text', params: { draft: '1' } });
}
