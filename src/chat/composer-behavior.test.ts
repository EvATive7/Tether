import { describe, expect, it } from 'vitest';

import { findRetryableMessage, findRetryableUserMessage, selectFailedUserMessages, shouldPreserveComposerInstance } from './composer-behavior';
import type { Attachment, Conversation, TimelineItem } from '@/types';

const attachment: Attachment = { id: 'image-1', kind: 'image', name: 'image.jpg', uri: 'file:///image.jpg', mimeType: 'image/jpeg', size: 20 };
const conversation: Conversation = {
  id: 'agent-canonical',
  hostId: 'host-1',
  workspaceId: 'workspace-1',
  title: 'Draft title',
  config: { provider: 'provider-1', modelId: 'model-1', thinkingId: '', modeId: '' },
  updatedAt: 10,
  status: 'idle',
  localDraftId: 'draft-local',
  items: [{
    id: 'client-message-1',
    clientMessageId: 'client-message-1',
    kind: 'user',
    text: 'keep me',
    createdAt: 10,
    sendStatus: 'failed',
    attachments: [{ ...attachment, uploadStatus: 'error', uploadError: 'offline' }],
  }],
};

describe('Composer conversation handoff behavior', () => {
  it('keeps the mounted Composer while a local draft becomes daemon-assigned identity', () => {
    expect(shouldPreserveComposerInstance('draft-local', 'draft-local')).toBe(true);
    expect(shouldPreserveComposerInstance('draft-local', 'agent-canonical', 'draft-local')).toBe(true);
    expect(shouldPreserveComposerInstance('draft-local', 'another-agent')).toBe(false);
  });

  it('matches failed messages by original text and attachment IDs so retry reuses the existing message', () => {
    expect(findRetryableUserMessage(conversation, 'keep me', [attachment])).toMatchObject({
      id: 'client-message-1',
      clientMessageId: 'client-message-1',
      sendStatus: 'failed',
    });
    expect(findRetryableUserMessage(conversation, 'changed text', [attachment])).toBeUndefined();
    expect(findRetryableUserMessage(conversation, 'keep me', [])).toBeUndefined();
  });
});

describe('failed user message candidates', () => {
  const failedUser = (id: string, text: string, attachmentIds: string[] = []): TimelineItem => ({
    id,
    clientMessageId: id,
    kind: 'user',
    text,
    createdAt: 10,
    sendStatus: 'failed',
    attachments: attachmentIds.map((entry) => ({ ...attachment, id: entry })),
  });

  it('keeps a shallow-equal candidate list while assistant text streams in', () => {
    const streaming: TimelineItem = { id: 'assistant-1', kind: 'assistant', text: 'partial', createdAt: 20, streaming: true };
    const base = { ...conversation, items: [failedUser('u-1', 'keep me'), streaming] };
    const first = selectFailedUserMessages(base);
    expect(first).toHaveLength(1);
    expect(first[0]).toMatchObject({ id: 'u-1', kind: 'user', sendStatus: 'failed' });

    const appended: Conversation = { ...base, items: [base.items[0]!, { ...streaming, text: 'partial plus more tokens' }] };
    const second = selectFailedUserMessages(appended);
    // The selector reruns but identical element references let useShallow skip the Composer render.
    expect(second).toEqual(first);
    expect(second.every((item, index) => item === first[index])).toBe(true);
    expect(findRetryableMessage(second, 'keep me', [])).toMatchObject({ id: 'u-1' });
    // Reuse a module-level empty array when there are no failed messages.
    expect(selectFailedUserMessages({ ...base, items: [streaming] })).toBe(selectFailedUserMessages(undefined));
  });

  it('picks the newest failed message exactly like the whole-conversation lookup', () => {
    const items: TimelineItem[] = [
      failedUser('u-1', 'retry me', ['image-1']),
      { id: 'assistant-1', kind: 'assistant', text: 'reply', createdAt: 20 },
      failedUser('u-2', 'retry me', ['image-1']),
      failedUser('u-3', 'other text', ['image-1']),
      failedUser('u-4', 'retry me', []),
      { id: 'a-2', kind: 'assistant', text: 'later', createdAt: 30, streaming: true },
    ];
    const withHistory: Conversation = { ...conversation, items };
    const candidates = selectFailedUserMessages(withHistory);
    expect(candidates.map((item) => item.id)).toEqual(['u-1', 'u-2', 'u-3', 'u-4']);
    expect(findRetryableMessage(candidates, 'retry me', [attachment])).toMatchObject({ id: 'u-2' });
    for (const [text, attachments] of [['retry me', [attachment]], ['other text', [attachment]], ['retry me', []], ['missing', []]] as const) {
      expect(findRetryableMessage(candidates, text, [...attachments])?.id)
        .toBe(findRetryableUserMessage(withHistory, text, [...attachments])?.id);
    }
  });
});
