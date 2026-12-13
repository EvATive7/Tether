import type { PaseoWorkspace } from '@getpaseo/client';

export type DirectoryChoice = { path: string; name?: string };

/** Preserve the remote filesystem's separators, case and symlink traversal semantics. */
export function absoluteDirectory(input: string): string | null {
  const path = input.trim();
  if (/[\u0000-\u001f\u007f]/.test(path)) return null;
  return /^(?:\/|[A-Za-z]:[\\/])/.test(path) ? path : null;
}

export function directoryChoices(entries: readonly DirectoryChoice[]): DirectoryChoice[] {
  const choices = new Map<string, DirectoryChoice>();
  for (const entry of entries) {
    const path = absoluteDirectory(entry.path);
    if (path && !choices.has(path)) choices.set(path, { ...entry, path });
  }
  return [...choices.values()];
}

export type WorkspaceAttempt = { path: string; title: string; key: string };

/** Keep the key after a lost response, scoped to one computer's form. */
export function workspaceAttempt(previous: WorkspaceAttempt | null, path: string, name: string, uuid: () => string): WorkspaceAttempt {
  const title = name.trim();
  return previous?.path === path && previous.title === title ? previous : { path, title, key: uuid() };
}

/** A directory subscription can upsert or remove the target before the RPC resolves. */
export function workspaceMergeAction(
  before: readonly PaseoWorkspace[],
  current: readonly PaseoWorkspace[],
  result: PaseoWorkspace,
  removed: boolean,
): 'keep' | 'upsert' | 'removed' {
  const previous = before.find((entry) => entry.id === result.id);
  const latest = current.find((entry) => entry.id === result.id);
  if (latest?.archivingAt || (!latest && (previous || removed))) return 'removed';
  if (latest && (latest !== previous || latest === result)) return 'keep';
  return result.archivingAt ? 'removed' : 'upsert';
}

export type WorkspaceErrorCode =
  | 'directory_not_found'
  | 'invalid_workspace_path'
  | 'workspace_permission_denied'
  | 'workspace_unsupported'
  | 'host_offline'
  | 'workspace_failed';

export class WorkspaceError extends Error {
  constructor(readonly code: WorkspaceErrorCode) {
    super(code);
  }
}

/** The SDK facade sometimes exposes only the daemon's message. Never echo paths in errors. */
export function workspaceError(error: unknown): WorkspaceError {
  if (error instanceof WorkspaceError) return error;
  const info = error as { code?: string; errorCode?: string; message?: string } | null;
  const detail = [info?.code, info?.errorCode, info?.message, typeof error === 'string' ? error : ''].join(' ');
  if (/directory[ _]not[ _]found|no such file or directory|ENOENT|ENOTDIR/i.test(detail)) return new WorkspaceError('directory_not_found');
  if (/permission[ _]denied|access[ _]denied|forbidden|not authorized|EACCES|EPERM/i.test(detail)) return new WorkspaceError('workspace_permission_denied');
  if (/offline|not[ _]connected|disconnect|connection[ _](lost|closed)|socket closed|daemon client closed/i.test(detail)) return new WorkspaceError('host_offline');
  return new WorkspaceError('workspace_failed');
}
