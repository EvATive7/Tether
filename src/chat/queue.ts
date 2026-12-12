import type { Attachment, QueuedMessage } from '@/types';

/** 托盘行视图（纯数据，文字在组件里翻译）。 */
export type QueueRowView = {
  id: string;
  preview: string;
  attachmentCount: number;
  /** 正在发送 / 命令进行中：按钮禁用。 */
  disabled: boolean;
  /** 只有本机刚发的消息能编辑（撤回后放回输入框）。 */
  editable: boolean;
};

/** 预览：把多行消息压成一行，去掉多余空白。 */
export function queuePreview(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

/**
 * 队列视图。`deliveredIds` 里的消息已经进了时间线（daemon 还短暂标着 dispatching），
 * 不要在托盘里再显示一次。
 */
export function presentQueue(
  items: readonly QueuedMessage[],
  options: { deliveredIds?: ReadonlySet<string>; busy?: ReadonlySet<string> } = {},
): QueueRowView[] {
  const delivered = options.deliveredIds;
  const busy = options.busy;
  const rows: QueueRowView[] = [];
  for (const item of items) {
    if (delivered?.has(item.id)) continue;
    const dispatching = item.state === 'dispatching';
    rows.push({
      id: item.id,
      preview: queuePreview(item.text),
      attachmentCount: item.attachments.length,
      disabled: dispatching || (busy?.has(item.id) ?? false),
      editable: item.editable,
    });
  }
  return rows;
}

/** 撤回结果：`withdrawn: false` 说明已经在发送了，只能提示用户。 */
export function withdrawOutcome(result: { withdrawn: boolean }): 'restored' | 'already_sending' {
  return result.withdrawn ? 'restored' : 'already_sending';
}

/** 输入框草稿（文字 + 附件）。 */
export type Draft = { text: string; attachments: Attachment[] };

/**
 * 把「编辑」撤回的消息合回输入框：输入框空着就直接放回，已经在写东西就把撤回的文字接在
 * 现有内容后面（空一行），附件按 id 去重后追加，不覆盖用户正在写的内容。
 */
export function mergeRestoredDraft(current: Draft, restored: Draft): Draft {
  const currentText = current.text;
  const restoredText = restored.text;
  const text = !restoredText
    ? currentText
    : !currentText.trim()
      ? restoredText
      : `${currentText}\n\n${restoredText}`;
  const seen = new Set(current.attachments.map((attachment) => attachment.id));
  const attachments = [...current.attachments];
  for (const attachment of restored.attachments) {
    if (seen.has(attachment.id)) continue;
    seen.add(attachment.id);
    attachments.push(attachment);
  }
  return { text, attachments };
}
