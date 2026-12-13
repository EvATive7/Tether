import type { Conversation, SelectTextDraft } from '@/types';
import { itemText } from './item-text';

export type SelectTextSource = { text: string; mono: boolean };

/** Prefer a temporary draft over item IDs when resolving selectable text. */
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
