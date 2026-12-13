import type { Attachment, QueuedMessage } from '@/types';

/** Tray row data. Components translate the labels. */
export type QueueRowView = {
  id: string;
  preview: string;
  attachmentCount: number;
  /** Disable controls while sending or running a command. */
  disabled: boolean;
  /** Only recently sent local messages can be withdrawn for editing. */
  editable: boolean;
};

/** Collapse whitespace for a single-line preview. */
export function queuePreview(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

/**
 * Messages in deliveredIds are already on the timeline even if the daemon still reports dispatching.
 * Hide them from the tray to avoid duplicates.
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

/** If withdrawn is false, sending has started and the UI can only notify the user. */
export function withdrawOutcome(result: { withdrawn: boolean }): 'restored' | 'already_sending' {
  return result.withdrawn ? 'restored' : 'already_sending';
}

/** Composer draft with text and attachments. */
export type Draft = { text: string; attachments: Attachment[] };

/**
 * Restore withdrawn messages into an empty composer or append after a blank line.
 * Append attachments deduplicated by ID to preserve work in progress.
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
