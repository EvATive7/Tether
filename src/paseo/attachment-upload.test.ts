import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  ATTACHMENT_READ_CHUNK_BYTES,
  MAX_ATTACHMENT_BYTES,
  readAttachmentBytes,
  uploadAttachment,
} from './attachment-upload';
import type { Attachment } from '@/types';

const fixtures = vi.hoisted(() => ({
  files: new Map<string, Uint8Array>(),
  uploads: [] as { fileName: string; mimeType: string; bytes: Uint8Array }[],
  failUpload: false,
}));

vi.mock('expo-file-system', () => ({
  FileMode: { ReadOnly: 'r' },
  File: class {
    constructor(private readonly uri: string) {}
    open() {
      const bytes = fixtures.files.get(this.uri);
      if (!bytes) throw new Error('missing_fixture');
      let offset = 0;
      return {
        get size() { return bytes.byteLength; },
        async readBytes(length: number) {
          const chunk = bytes.slice(offset, offset + length);
          offset += chunk.byteLength;
          return chunk;
        },
        close() {},
      };
    }
  },
}));

vi.mock('./sdk', () => ({
  uploadFile: vi.fn(async (_client: unknown, input: { fileName: string; mimeType: string; bytes: Uint8Array }) => {
    fixtures.uploads.push(input);
    if (fixtures.failUpload) throw new Error('network_failed');
    return {
      type: 'uploaded_file' as const,
      id: `uploaded-${fixtures.uploads.length}`,
      fileName: input.fileName,
      mimeType: input.mimeType,
      size: input.bytes.byteLength,
      path: `/remote/${input.fileName}`,
    };
  }),
}));

const file: Attachment = {
  id: 'attachment-1',
  kind: 'file',
  name: 'large.bin',
  uri: 'file:///large.bin',
  mimeType: 'application/octet-stream',
  size: ATTACHMENT_READ_CHUNK_BYTES + 3,
};

describe('attachment upload', () => {
  beforeEach(() => {
    fixtures.files.clear();
    fixtures.uploads.length = 0;
    fixtures.failUpload = false;
  });

  it('reads in bounded chunks and reports real local-read progress before indeterminate upload', async () => {
    fixtures.files.set(file.uri!, new Uint8Array(file.size).fill(7));
    const updates: { uploadStatus?: string; progress?: number }[] = [];

    const result = await uploadAttachment({} as never, file, { onUpdate: (update) => updates.push(update) });

    expect(fixtures.uploads[0]?.bytes).toHaveLength(file.size);
    expect(updates).toEqual([
      { uploadStatus: 'reading', progress: 0 },
      { uploadStatus: 'reading', progress: ATTACHMENT_READ_CHUNK_BYTES / file.size },
      { uploadStatus: 'reading', progress: 1 },
      { uploadStatus: 'uploading' },
      {
        uploadStatus: 'uploaded',
        progress: 1,
        uploaded: expect.objectContaining({ id: 'uploaded-1', path: '/remote/large.bin' }),
      },
    ]);
    expect(result).not.toHaveProperty('role');
  });

  it('marks uploaded images with the protocol role instead of using the legacy base64 images field', async () => {
    const image = { ...file, kind: 'image' as const, name: 'photo.png', mimeType: 'image/png' };
    fixtures.files.set(image.uri!, new Uint8Array([1, 2, 3]));

    await expect(uploadAttachment({} as never, image)).resolves.toMatchObject({
      type: 'uploaded_file',
      role: 'image',
      mimeType: 'image/png',
    });
  });

  it('cancels during local reading and never starts an SDK upload', async () => {
    fixtures.files.set(file.uri!, new Uint8Array(file.size));
    const controller = new AbortController();

    await expect(readAttachmentBytes(file.uri!, file.size, {
      signal: controller.signal,
      onUpdate: (update) => {
        if (update.progress && update.progress < 1) controller.abort(new Error('user_canceled'));
      },
    })).rejects.toThrow('user_canceled');
    expect(fixtures.uploads).toHaveLength(0);
  });

  it('rejects oversized files before allocating their full payload', async () => {
    fixtures.files.set('file:///huge.bin', new Uint8Array(0));
    const huge = { ...file, uri: 'file:///huge.bin', size: MAX_ATTACHMENT_BYTES + 1 };
    await expect(readAttachmentBytes(huge.uri, huge.size)).rejects.toThrow('attachment_too_large');
  });

  it('can retry a failed SDK upload from the original local URI', async () => {
    fixtures.files.set(file.uri!, new Uint8Array([1, 2, 3]));
    fixtures.failUpload = true;
    await expect(uploadAttachment({} as never, file)).rejects.toThrow('network_failed');

    fixtures.failUpload = false;
    await expect(uploadAttachment({} as never, file)).resolves.toMatchObject({ id: 'uploaded-2' });
    expect(fixtures.uploads).toHaveLength(2);
  });
});
