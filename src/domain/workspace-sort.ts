import type { Conversation, Workspace } from '@/types';

export const WORKSPACE_PAGE_SIZE = 20;

/**
 * Order pinned workspaces by newest pin and the rest by most recent use.
 * Use the later of conversation activity and local selection time.
 * Without either, prefer the default workspace and then sort alphabetically.
 */
export function sortWorkspacesForHost(
  workspaces: readonly Workspace[],
  hostId: string,
  conversations: Readonly<Record<string, Conversation>>,
  workspaceUsedAt: Readonly<Record<string, number>>,
  preferredWorkspaceId?: string,
): Workspace[] {
  if (!hostId) return [];
  const latestByWorkspace = new Map<string, number>();
  for (const conv of Object.values(conversations)) {
    if (conv.hostId !== hostId || !conv.workspaceId) continue;
    const prev = latestByWorkspace.get(conv.workspaceId) ?? 0;
    if (conv.updatedAt > prev) latestByWorkspace.set(conv.workspaceId, conv.updatedAt);
  }
  const activity = (workspace: Workspace) =>
    Math.max(workspaceUsedAt[workspace.id] ?? 0, latestByWorkspace.get(workspace.id) ?? 0);

  return workspaces
    .filter((workspace) => workspace.hostId === hostId)
    .sort((a, b) => {
      if (a.pinnedAt && b.pinnedAt) {
        const pinDiff = Date.parse(b.pinnedAt) - Date.parse(a.pinnedAt);
        if (pinDiff) return pinDiff;
      } else if (a.pinnedAt || b.pinnedAt) {
        return a.pinnedAt ? -1 : 1;
      }
      const diff = activity(b) - activity(a);
      if (diff !== 0) return diff;
      if (preferredWorkspaceId) {
        if (a.id === preferredWorkspaceId && b.id !== preferredWorkspaceId) return -1;
        if (b.id === preferredWorkspaceId && a.id !== preferredWorkspaceId) return 1;
      }
      return a.name.localeCompare(b.name);
    });
}
