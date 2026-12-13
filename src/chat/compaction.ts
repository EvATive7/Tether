import type { TranslationKey } from '@/i18n/keys';
import type { ToolItem } from '@/types';

export type CompactionLabel = { key: TranslationKey; params?: { tokens: number } };

/**
 * Compaction labels cover active, automatic, manual, approximate prior token count and completed states.
 * Match the official priority in a testable pure function: loading > auto > manual > tokens > done.
 */
export function compactionLabel(item: Pick<ToolItem, 'status' | 'compactionTrigger' | 'compactionPreTokens'>): CompactionLabel {
  if (item.status === 'running') return { key: 'chat.compactionLoading' };
  if (item.compactionTrigger === 'auto') return { key: 'chat.compactionAuto' };
  if (item.compactionTrigger === 'manual') return { key: 'chat.compactionManual' };
  const preTokens = item.compactionPreTokens;
  if (typeof preTokens === 'number' && preTokens > 0) {
    return { key: 'chat.compactionTokens', params: { tokens: Math.round(preTokens / 1000) } };
  }
  return { key: 'chat.compactionDone' };
}
