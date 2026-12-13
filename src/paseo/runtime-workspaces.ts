import type { PaseoWorkspaceUpdate } from '@getpaseo/client';

import { useApp } from '../store/app';
import type { HostSync, RuntimeContext } from './runtime-types';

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
