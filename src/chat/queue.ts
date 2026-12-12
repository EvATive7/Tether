import type { QueuedMessage } from '@/types';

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
