import { useApp } from '../store/app';
import type { Attachment, TimelineItem } from '@/types';
import { findCachedImageUri, saveCachedImageBytes } from './image-cache';
import type { RuntimeContext, WorkspaceDirectoryListing, WorkspaceFileRead } from './runtime-types';
import { readFile } from './sdk';

export class RuntimeFiles {
  private readonly imageFetches = new Map<string, Promise<string | null>>();

  constructor(
    private readonly ctx: Pick<RuntimeContext, 'getClient'>,
    private readonly patchAttachmentUri: (conversationId: string, attachmentId: string, uploadedId: string | undefined, uri: string) => void,
  ) {}

  async readWorkspaceFile(
    target: { hostId: string; cwd: string; path: string },
    maxBytes: number,
    timeoutMs: number,
  ): Promise<WorkspaceFileRead> {
    if (!target.cwd) throw new Error('workspace_missing');
    const client = this.ctx.getClient(target.hostId);
    if (!client) throw new Error('host_offline');
    const result = await readFile(client, target.cwd, target.path, maxBytes, timeoutMs);
    return {
      bytes: result.bytes,
      kind: result.kind,
      mime: result.mime,
      size: result.size,
      path: result.path,
      modifiedAt: result.modifiedAt,
    };
  }

  /** List directory contents relative to cwd. Use '.' for the root. */
  async listWorkspaceDirectory(target: { hostId: string; cwd: string; path: string }): Promise<WorkspaceDirectoryListing> {
    if (!target.cwd) throw new Error('workspace_missing');
    const client = this.ctx.getClient(target.hostId);
    if (!client) throw new Error('host_offline');
    const listing = await client.listDirectory(target.cwd, target.path || '.');
    return { path: listing.path, entries: listing.entries };
  }

  async ensureImageUri(conversationId: string, attachment: Attachment): Promise<string | null> {
    if (attachment.kind !== 'image') return null;
    const cacheKey = attachment.uploaded?.id ?? attachment.id;
    const cached = findCachedImageUri(cacheKey, attachment.mimeType, attachment.name);
    if (cached) {
      this.patchAttachmentUri(conversationId, attachment.id, attachment.uploaded?.id, cached);
      return cached;
    }
    const remotePath = attachment.uploaded?.path;
    if (!remotePath) return null;
    const inflight = this.imageFetches.get(cacheKey);
    if (inflight) return inflight;

    const task = (async () => {
      const conversation = useApp.getState().conversations[conversationId];
      if (!conversation) return null;
      const client = this.ctx.getClient(conversation.hostId);
      if (!client) return null;
      const workspace = useApp.getState().workspaces.find((entry) => entry.id === conversation.workspaceId);
      const { dir, base } = splitRemotePath(remotePath);
      let fileResult: Awaited<ReturnType<typeof readFile>> | null = null;
      if (workspace?.path) {
        try {
          fileResult = await readFile(client, workspace.path, remotePath);
        } catch {
          fileResult = null;
        }
      }
      if (!fileResult && dir) {
        try {
          fileResult = await readFile(client, dir, base || remotePath);
        } catch {
          fileResult = null;
        }
      }
      if (!fileResult?.bytes.byteLength) return null;
      const localUri = await saveCachedImageBytes(
        cacheKey,
        fileResult.bytes,
        fileResult.mime || attachment.mimeType,
        attachment.name,
      );
      if (!localUri) return null;
      this.patchAttachmentUri(conversationId, attachment.id, attachment.uploaded?.id, localUri);
      return localUri;
    })().finally(() => {
      if (this.imageFetches.get(cacheKey) === task) this.imageFetches.delete(cacheKey);
    });
    this.imageFetches.set(cacheKey, task);
    return task;
  }
}

export function hydrateCachedImageUris(items: TimelineItem[]): TimelineItem[] {
  let anyChanged = false;
  const next = items.map((item) => {
    if (item.kind !== 'user' || !item.attachments?.length) return item;
    let itemChanged = false;
    const attachments = item.attachments.map((attachment) => {
      if (attachment.kind !== 'image' || attachment.uri || !attachment.uploaded?.id) return attachment;
      const cached = findCachedImageUri(attachment.uploaded.id, attachment.mimeType, attachment.name);
      if (!cached) return attachment;
      itemChanged = true;
      return { ...attachment, uri: cached };
    });
    if (!itemChanged) return item;
    anyChanged = true;
    return { ...item, attachments };
  });
  return anyChanged ? next : items;
}

function splitRemotePath(remotePath: string): { dir: string; base: string } {
  const idx = Math.max(remotePath.lastIndexOf('/'), remotePath.lastIndexOf('\\'));
  if (idx < 0) return { dir: '', base: remotePath };
  return { dir: remotePath.slice(0, idx) || '/', base: remotePath.slice(idx + 1) };
}
