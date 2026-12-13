import type { PaseoWorkspaceUpdate } from '@getpaseo/client';

import { useApp } from '../store/app';
import type { HostSync, RuntimeContext } from './runtime-types';
import { absoluteDirectory, directoryChoices, type DirectoryChoice, workspaceError, WorkspaceError, workspaceMergeAction } from './workspace-directory';

export class RuntimeWorkspaces {
  constructor(
    private readonly ctx: Pick<RuntimeContext, 'getClient' | 'getHost'>,
    private readonly onWorkspaceUpdate: (host: HostSync, update: PaseoWorkspaceUpdate) => void,
  ) {}

  supportsWorkspacePinning(hostId: string): boolean {
    const info = this.ctx.getClient(hostId)?.getLastServerInfoMessage();
    return info?.features?.workspacePinning === true && (!info.permissions || info.permissions.includes('workspace.manage'));
  }

  supportsWorkspaceManagement(hostId: string): boolean {
    const info = this.ctx.getClient(hostId)?.getLastServerInfoMessage();
    // No dedicated title/archive flags. Only manage daemon workspaces, never legacy synthesized ones.
    return info?.features?.workspaceMultiplicity === true
      && (!info.permissions || info.permissions.includes('workspace.manage') || info.permissions.includes('hub.execute'));
  }

  workspaceAccess(hostId: string) {
    const info = this.ctx.getClient(hostId)?.getLastServerInfoMessage();
    const permissions = info?.permissions;
    const read = !permissions || permissions.includes('workspace.read');
    return {
      open: info?.features?.workspaceMultiplicity === true && (!permissions || permissions.includes('workspace.manage')),
      projects: info?.features?.projectList === true && (read || !!permissions?.includes('hub.execute')),
      suggestions: !!info && read,
    };
  }

  private onlineHost(hostId: string) {
    const host = this.ctx.getHost(hostId);
    if (!host || this.ctx.getClient(hostId) !== host.client || !useApp.getState().hosts.some((h) => h.id === hostId && h.online)) {
      throw new WorkspaceError('host_offline');
    }
    return host;
  }

  async listProjects(hostId: string): Promise<DirectoryChoice[]> {
    const host = this.onlineHost(hostId);
    if (!this.workspaceAccess(hostId).projects) return [];
    try {
      const { projects } = await host.api.projects.list();
      return directoryChoices(projects.map((project) => ({
        name: project.projectCustomName || project.projectDisplayName,
        path: project.projectRootPath,
      })));
    } catch (error) {
      throw workspaceError(error);
    }
  }

  async suggestDirectories(hostId: string, query: string): Promise<DirectoryChoice[]> {
    const host = this.onlineHost(hostId);
    if (!query.trim() || !this.workspaceAccess(hostId).suggestions) return [];
    try {
      const result = await host.client.getDirectorySuggestions({
        query: query.trim(), includeFiles: false, includeDirectories: true, limit: 20,
      });
      if (result.error) throw workspaceError(result.error);
      return directoryChoices(result.directories.map((path) => ({ path })));
    } catch (error) {
      throw workspaceError(error);
    }
  }

  openWorkspace(hostId: string, path: string) {
    return this.resolveWorkspace(hostId, path);
  }

  createWorkspace(hostId: string, path: string, idempotencyKey: string, title?: string) {
    return this.resolveWorkspace(hostId, path, { idempotencyKey, title: title?.trim() });
  }

  private async resolveWorkspace(hostId: string, input: string, create?: { idempotencyKey: string; title?: string }): Promise<string> {
    const host = this.onlineHost(hostId);
    if (!this.workspaceAccess(hostId).open) {
      throw new WorkspaceError(host.client.getLastServerInfoMessage()?.features?.workspaceMultiplicity
        ? 'workspace_permission_denied' : 'workspace_unsupported');
    }
    const path = absoluteDirectory(input);
    if (!path) throw new WorkspaceError('invalid_workspace_path');
    const client = host.client;
    const before = host.workspaces;
    const generation = host.lastDirectoryGeneration;
    const priorRemovals = new Set([...host.directoryWorkspaceDeltas].filter(([, value]) => value === null).map(([id]) => id));
    try {
      const handle = create
        ? await host.api.workspaces.create({
            source: { kind: 'directory', path },
            idempotencyKey: create.idempotencyKey,
            ...(create.title ? { title: create.title } : {}),
          })
        : await host.api.workspaces.open({ cwd: path });
      const result = handle.current() ?? await handle.refresh();
      if (this.onlineHost(hostId) !== host || host.client !== client || host.lastDirectoryGeneration !== generation) {
        throw new WorkspaceError('host_offline');
      }
      if (!result || result.id !== handle.id) throw new WorkspaceError('workspace_failed');
      const removed = host.directoryWorkspaceDeltas.get(result.id) === null && !priorRemovals.has(result.id);
      const action = workspaceMergeAction(before, host.workspaces, result, removed);
      if (action === 'removed') throw new WorkspaceError('workspace_failed');
      if (action === 'upsert') this.onWorkspaceUpdate(host, { kind: 'upsert', workspace: result });
      return result.id;
    } catch (error) {
      throw workspaceError(error);
    }
  }

  private workspaceTarget(hostId: string, workspaceId: string) {
    const host = this.ctx.getHost(hostId);
    if (!host || !useApp.getState().hosts.some((h) => h.id === hostId && h.online)) throw new Error('host_offline');
    const before = host.workspaces.find((entry) => entry.id === workspaceId);
    if (!before) throw new Error('workspace_not_found');
    return { host, before, handle: host.api.workspaces.ref(workspaceId) };
  }

  async setWorkspacePinned(hostId: string, workspaceId: string, pinned: boolean): Promise<void> {
    if (!this.supportsWorkspacePinning(hostId)) return;
    const { host, before, handle } = this.workspaceTarget(hostId, workspaceId);
    const { pinnedAt } = await handle.setPinned(pinned);
    // Subscriptions can beat RPC responses. Preserve newer pins and never revive removed workspaces.
    if (this.ctx.getHost(hostId) !== host) return;
    const current = host.workspaces.find((entry) => entry.id === workspaceId);
    if (current && current.pinnedAt === before.pinnedAt && current.pinnedAt !== pinnedAt) {
      this.onWorkspaceUpdate(host, { kind: 'upsert', workspace: { ...current, pinnedAt } });
    }
  }

  async renameWorkspace(hostId: string, workspaceId: string, name: string): Promise<void> {
    if (!this.supportsWorkspaceManagement(hostId)) throw new Error('workspace_management_unsupported');
    const { host, before, handle } = this.workspaceTarget(hostId, workspaceId);
    if (!name.trim()) throw new Error('workspace_title_empty');
    const { title } = await handle.setTitle(name.trim());
    if (!title) throw new Error('workspace_title_empty');
    if (this.ctx.getHost(hostId) !== host) return;
    const current = host.workspaces.find((entry) => entry.id === workspaceId);
    if (current && current.name === before.name && current.title === before.title && current.title !== title) {
      this.onWorkspaceUpdate(host, { kind: 'upsert', workspace: { ...current, title, name: title } });
    }
  }

  async archiveWorkspace(hostId: string, workspaceId: string): Promise<void> {
    if (!this.supportsWorkspaceManagement(hostId)) throw new Error('workspace_management_unsupported');
    const { host, before, handle } = this.workspaceTarget(hostId, workspaceId);
    const result = await handle.archive();
    // Unlike setTitle, archive resolves even when the daemon rejects or cancels it.
    if (result.error || !result.archivedAt || result.workspaceId !== workspaceId) throw new Error('workspace_archive_failed');
    if (this.ctx.getHost(hostId) !== host) return;
    const current = host.workspaces.find((entry) => entry.id === workspaceId);
    if (current === before || current?.archivingAt) {
      this.onWorkspaceUpdate(host, { kind: 'remove', id: workspaceId });
    }
  }
}
