import type { Attachment, Conversation, TimelineItem, UserItem } from '@/types';

export function shouldPreserveComposerInstance(
  createdDraftId: string | null,
  activeConversationId: string | null,
  conversationLocalDraftId?: string,
): boolean {
  return !!createdDraftId && (activeConversationId === createdDraftId || conversationLocalDraftId === createdDraftId);
}

export function findRetryableUserMessage(
  conversation: Conversation | undefined,
  text: string,
  attachments: Attachment[],
): UserItem | undefined {
  const attachmentIds = attachments.map((attachment) => attachment.id).join('|');
  const item = [...(conversation?.items ?? [])].reverse().find((entry: TimelineItem) =>
    entry.kind === 'user' && entry.sendStatus === 'failed' && entry.text === text &&
    (entry.attachments ?? []).map((attachment) => attachment.id).join('|') === attachmentIds,
  );
  return item?.kind === 'user' ? item : undefined;
}
