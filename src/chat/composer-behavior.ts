import type { Attachment, Conversation, UserItem } from '@/types';

/** 空候选用模块级常量：selector 每次返回同一个引用，不会触发重渲染。 */
const NO_FAILED_MESSAGES: UserItem[] = [];

/**
 * 当前对话里发送失败的 user 条目。
 * 流式 token 只会换掉 assistant 条目，候选列表逐项引用不变（浅相等），Composer 因此不重渲染。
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

/** 从候选里挑最新的一条 text 与附件 id 序列都相同的 failed 消息。 */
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

/** 等价的整条对话版本：先取候选再挑，行为和以前逐条倒序扫描完全一致。 */
export function findRetryableUserMessage(
  conversation: Conversation | undefined,
  text: string,
  attachments: Attachment[],
): UserItem | undefined {
  return findRetryableMessage(selectFailedUserMessages(conversation), text, attachments);
}
