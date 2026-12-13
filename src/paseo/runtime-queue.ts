import type { PaseoAgentQueueItem } from '@getpaseo/client';

import { useApp } from '../store/app';
import type { Attachment, QueuedMessage, TimelineItem } from '@/types';
import type { HostSync, RuntimeContext } from './runtime-types';
import type { MobileDaemonClient } from './sdk';

export class RuntimeQueue {
  /** One outgoing queue subscription per open conversation. */
  private readonly queueSubscriptions = new Map<string, () => void>();

  constructor(private readonly ctx: Pick<RuntimeContext, 'getClient' | 'hostIdFor'>) {}

  /** Subscribe to the outgoing queue only for the currently open session. */
  subscribeQueue(host: HostSync, conversationId: string): void {
    if (this.queueSubscriptions.has(conversationId)) return;
    const client = this.ctx.getClient(this.ctx.hostIdFor(host));
    if (!client || !supportsAgentMessageQueue(client)) return;
    let store: ReturnType<MobileDaemonClient['agentQueue']>;
    try {
      store = client.agentQueue(conversationId);
    } catch {
      return;
    }
    const publish = () => {
      const snapshot = store.getSnapshot();
      const items = snapshot.data?.items ?? [];
      const delivered = deliveredMessageIds(useApp.getState().conversations[conversationId]?.items ?? []);
      useApp.getState().setQueue(
        conversationId,
        items.map(mapQueuedMessage).filter((item) => !delivered.has(item.id)),
      );
    };
    const unsubscribe = store.subscribe(publish);
    this.queueSubscriptions.set(conversationId, unsubscribe);
    publish();
  }

  consumeDeliveredQueue(conversationId: string, items: readonly TimelineItem[]): void {
    const state = useApp.getState();
    const queue = state.queues[conversationId];
    if (!queue?.length) return;
    const delivered = deliveredMessageIds(items);
    const remaining = queue.filter((item) => !delivered.has(item.id));
    if (remaining.length !== queue.length) state.setQueue(conversationId, remaining);
  }

  releaseQueue(conversationId: string): void {
    const unsubscribe = this.queueSubscriptions.get(conversationId);
    if (!unsubscribe) return;
    this.queueSubscriptions.delete(conversationId);
    unsubscribe();
    useApp.getState().setQueue(conversationId, []);
  }

  stop(): void {
    for (const unsubscribe of [...this.queueSubscriptions.values()]) unsubscribe();
    this.queueSubscriptions.clear();
  }

  async withdrawQueuedMessage(conversationId: string, messageId: string): Promise<QueuedMessage | null> {
    const conversation = useApp.getState().conversations[conversationId];
    if (!conversation) throw new Error('conversation_not_found');
    const client = this.ctx.getClient(conversation.hostId);
    if (!client) throw new Error('host_offline');
    const result = await client.withdrawAgentQueueItem(conversationId, messageId);
    return result.withdrawn ? mapQueuedMessage(result.item) : null;
  }
}

/** Whether the host supports the server queue introduced in 0.18.2. */
export function supportsAgentMessageQueue(client: MobileDaemonClient): boolean {
  return client.getLastServerInfoMessage()?.features?.agentMessageQueue === true;
}

/** User message IDs already on the timeline. Hide duplicate dispatching entries. */
function deliveredMessageIds(items: readonly TimelineItem[]): Set<string> {
  const ids = new Set<string>();
  for (const item of items) {
    if (item.kind !== 'user' || (!item.seqRange && item.sendStatus !== 'sent')) continue;
    ids.add(item.id);
    if (item.messageId) ids.add(item.messageId);
    if (item.clientMessageId) ids.add(item.clientMessageId);
  }
  return ids;
}

/** Mirror queued messages with uploaded attachments ready for editing. */
function mapQueuedMessage(item: PaseoAgentQueueItem): QueuedMessage {
  return {
    id: item.id,
    text: item.text,
    attachments: queuedAttachments(item),
    state: item.state === 'dispatching' ? 'dispatching' : 'queued',
    editable: item.sender.kind === 'user',
  };
}

function queuedAttachments(item: PaseoAgentQueueItem): Attachment[] {
  return (item.attachments ?? []).flatMap((attachment) => {
    if (attachment.type !== 'uploaded_file') return [];
    return [{
      id: attachment.id,
      kind: attachment.role === 'image' ? 'image' as const : 'file' as const,
      name: attachment.fileName,
      mimeType: attachment.mimeType,
      size: attachment.size,
      uploadStatus: 'uploaded' as const,
      progress: 1,
      uploaded: {
        id: attachment.id,
        fileName: attachment.fileName,
        mimeType: attachment.mimeType,
        size: attachment.size,
        path: attachment.path,
      },
    }];
  });
}
