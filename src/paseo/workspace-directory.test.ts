import type { PaseoWorkspace } from '@getpaseo/client';
import { describe, expect, it } from 'vitest';

import { absoluteDirectory, directoryChoices, workspaceAttempt, workspaceError, workspaceMergeAction } from './workspace-directory';

describe('remote directories', () => {
  it.each(['/', '/opt/My Project', 'C:\\', 'D:\\work\\repo', 'e:/work', '/tmp/link/../repo'])('preserves absolute paths like %s', (path) => {
    expect(absoluteDirectory(`  ${path}  `)).toBe(path);
  });

  it.each(['', 'src/app', '../work', 'C:', 'D:relative', '~/work', 'file:///work', '/tmp/a\nb', '/tmp/\0'])('rejects %s', (path) => {
    expect(absoluteDirectory(path)).toBeNull();
  });

  it('reuses a key on retry and issues a new one for a changed folder or title', () => {
    let counter = 0;
    const uuid = () => String(++counter);
    const first = workspaceAttempt(null, '/repo', ' Phone ', uuid);
    expect(first).toEqual({ path: '/repo', title: 'Phone', key: '1' });
    expect(workspaceAttempt(first, '/repo', 'Phone', uuid)).toBe(first);
    expect(workspaceAttempt(first, '/other', 'Phone', uuid).key).toBe('2');
    expect(workspaceAttempt(first, '/repo', 'Second', uuid).key).toBe('3');
  });

  it('drops invalid and duplicate choices without folding case', () => {
    expect(directoryChoices([
      { name: 'Project', path: '/work' }, { path: '/work ' }, { path: 'relative' }, { path: '/Work' },
    ])).toEqual([{ name: 'Project', path: '/work' }, { path: '/Work' }]);
  });
});

describe('workspace response reconciliation', () => {
  const old = { id: 'w', name: 'Old' } as PaseoWorkspace;
  const response = { ...old, name: 'Response' };
  const newer = { ...old, name: 'Updated' };

  it('applies new workspaces and refreshes unchanged records', () => {
    expect(workspaceMergeAction([], [], response, false)).toBe('upsert');
    expect(workspaceMergeAction([old], [old], response, false)).toBe('upsert');
  });

  it('preserves subscription updates for both new and existing IDs', () => {
    expect(workspaceMergeAction([], [newer], response, false)).toBe('keep');
    expect(workspaceMergeAction([old], [newer], response, false)).toBe('keep');
    expect(workspaceMergeAction([], [response], response, false)).toBe('keep');
  });

  it('ignores removed or archiving workspaces', () => {
    expect(workspaceMergeAction([old], [], response, false)).toBe('removed');
    expect(workspaceMergeAction([], [], response, true)).toBe('removed');
    expect(workspaceMergeAction([], [{ ...newer, archivingAt: '2026-01-01' }], response, false)).toBe('removed');
  });

  it('maps structured errors and omits remote details', () => {
    expect(workspaceError({ errorCode: 'directory_not_found' }).code).toBe('directory_not_found');
    expect(workspaceError(new Error('Permission denied: /private')).message).toBe('workspace_permission_denied');
    expect(workspaceError({ code: 'DAEMON_CONNECTION_LOST' }).code).toBe('host_offline');
    expect(workspaceError(new Error('Daemon client closed')).code).toBe('host_offline');
    expect(workspaceError(null).code).toBe('workspace_failed');
  });
});
