import type { Attachment, Conversation, UserItem } from '@/types';

/** Reuse the same empty array so selectors skip rerenders. */
const NO_FAILED_MESSAGES: UserItem[] = [];

/**
 * Failed user entries in the current conversation.
 * Streaming replaces only assistant entries, so shallow equality prevents Composer rerenders.
 */
export function selectFailedUserMessages(conversation: Conversation | undefined): UserItem[] {
  const items = conversation?.items;
  if (!items?.length) return NO_FAILED_MESSAGES;
  const failed = items.filter((item): item is UserItem => item.kind === 'user' && item.sendStatus === 'failed');
  return failed.length ? failed : NO_FAILED_MESSAGES;
}

export function shouldPreserveComposerInstance(
  createdDraftId: string | null,
  activeConversationId: string | null,
  conversationLocalDraftId?: string,
): boolean {
  return !!createdDraftId && (activeConversationId === createdDraftId || conversationLocalDraftId === createdDraftId);
}

/** Find the newest failure matching both text and ordered attachment IDs. */
export function findRetryableMessage(
  candidates: readonly UserItem[],
  text: string,
  attachments: Attachment[],
): UserItem | undefined {
  const attachmentIds = attachments.map((attachment) => attachment.id).join('|');
  for (let i = candidates.length - 1; i >= 0; i -= 1) {
    const entry = candidates[i]!;
    if (entry.text !== text) continue;
    if ((entry.attachments ?? []).map((attachment) => attachment.id).join('|') === attachmentIds) return entry;
  }
  return undefined;
}

/** Selecting candidates first gives the same result as scanning the entire conversation backwards. */
export function findRetryableUserMessage(
  conversation: Conversation | undefined,
  text: string,
  attachments: Attachment[],
): UserItem | undefined {
  return findRetryableMessage(selectFailedUserMessages(conversation), text, attachments);
}
