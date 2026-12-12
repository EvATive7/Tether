import type { TranslationKey } from '@/i18n/keys';
import type { ToolItem } from '@/types';

export type CompactionLabel = { key: TranslationKey; params?: { tokens: number } };

/**
 * 压缩行的文案：进行中 / 自动 / 手动 / 带 token 数（压缩前约 N k tokens）/ 普通完成。
 * 纯函数，方便单测；优先级与官方一致：loading > auto > manual > tokens > 完成。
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
