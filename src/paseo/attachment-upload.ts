import { File, FileMode } from 'expo-file-system';

import { uploadFile, type MobileDaemonClient } from './sdk';
import type { Attachment } from '@/types';

export const ATTACHMENT_READ_CHUNK_BYTES = 1024 * 1024;
export const MAX_ATTACHMENT_BYTES = 32 * 1024 * 1024;

export type AttachmentUploadUpdate = Pick<Attachment, 'uploadStatus' | 'progress' | 'uploadError' | 'uploaded'>;

export type AttachmentUploadOptions = {
  signal?: AbortSignal;
  onUpdate?: (update: AttachmentUploadUpdate) => void;
};

export async function uploadAttachment(
  client: MobileDaemonClient,
  attachment: Attachment,
  options: AttachmentUploadOptions = {},
): Promise<NonNullable<Attachment['uploaded']> & { type: 'uploaded_file'; role?: 'image' }> {
  if (attachment.uploaded) {
    options.onUpdate?.({ uploadStatus: 'uploaded', progress: 1, uploaded: attachment.uploaded });
    return {
      type: 'uploaded_file',
      ...attachment.uploaded,
      ...(attachment.kind === 'image' ? { role: 'image' as const } : {}),
    };
  }
  if (!attachment.uri) throw new Error('attachment_uri_missing');
  try {
    const bytes = await readAttachmentBytes(attachment.uri, attachment.size, options);
    throwIfAborted(options.signal);
    // Paseo 0.20.3 accepts only a complete byte array and exposes no upload progress or
    // cancellation hook. Keep this phase indeterminate rather than fabricating a percentage.
    options.onUpdate?.({ uploadStatus: 'uploading' });
    const uploaded = await uploadFile(client, {
      fileName: attachment.name,
      mimeType: attachment.mimeType,
      bytes,
    });
    const metadata = {
      id: uploaded.id,
      fileName: uploaded.fileName,
      mimeType: uploaded.mimeType,
      size: uploaded.size,
      path: uploaded.path,
    };
    options.onUpdate?.({ uploadStatus: 'uploaded', progress: 1, uploaded: metadata });
    return {
      ...uploaded,
      ...(attachment.kind === 'image' ? { role: 'image' as const } : {}),
    };
  } catch (error) {
    options.onUpdate?.({
      uploadStatus: 'error',
      uploadError: error instanceof Error ? error.message : 'attachment_upload_failed',
    });
    throw error;
  }
}

export async function readAttachmentBytes(
  uri: string,
  declaredSize: number,
  options: AttachmentUploadOptions = {},
): Promise<Uint8Array<ArrayBuffer>> {
  throwIfAborted(options.signal);
  if (!Number.isSafeInteger(declaredSize) || declaredSize < 0) throw new Error('attachment_size_invalid');
  if (declaredSize > MAX_ATTACHMENT_BYTES) throw new Error('attachment_too_large');
  const file = new File(uri);
  const handle = file.open(FileMode.ReadOnly);
  try {
    const fileSize = handle.size ?? declaredSize;
    if (!Number.isSafeInteger(fileSize) || fileSize < 0) throw new Error('attachment_size_invalid');
    if (fileSize > MAX_ATTACHMENT_BYTES) throw new Error('attachment_too_large');
    const result = new Uint8Array(fileSize);
    let offset = 0;
    options.onUpdate?.({ uploadStatus: 'reading', progress: fileSize === 0 ? 1 : 0 });
    while (offset < fileSize) {
      throwIfAborted(options.signal);
      const chunk = await handle.readBytes(Math.min(ATTACHMENT_READ_CHUNK_BYTES, fileSize - offset));
      if (chunk.byteLength === 0) throw new Error('attachment_read_incomplete');
      result.set(chunk, offset);
      offset += chunk.byteLength;
      options.onUpdate?.({ uploadStatus: 'reading', progress: fileSize === 0 ? 1 : offset / fileSize });
      // Yield a macrotask so React Native can paint progress between large chunks.
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
    }
    return result;
  } finally {
    handle.close();
  }
}

function throwIfAborted(signal?: AbortSignal): void {
  if (!signal?.aborted) return;
  throw signal.reason instanceof Error ? signal.reason : new Error('attachment_upload_canceled');
}
