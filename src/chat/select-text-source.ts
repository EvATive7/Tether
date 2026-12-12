import type { Conversation, SelectTextDraft } from '@/types';
import { itemText } from './item-text';

export type SelectTextSource = { text: string; mono: boolean };

/** 选择文本页要显示的内容：优先临时草稿，否则按条目 id 取。纯函数，方便单测。 */
export function selectTextSource({
  draft,
  conversation,
  itemIds,
}: {
  draft: SelectTextDraft | null;
  conversation: Conversation | undefined;
  itemIds: readonly string[];
}): SelectTextSource {
  if (draft) return { text: draft.text, mono: draft.mono };
  return { text: itemText(conversation, itemIds), mono: false };
}
