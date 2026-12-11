import { describe, expect, it } from 'vitest';

import { findRetryableUserMessage, shouldPreserveComposerInstance } from './composer-behavior';
import type { Attachment, Conversation } from '@/types';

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
