import type { Conversation, Workspace } from '@/types';

export const WORKSPACE_PAGE_SIZE = 20;

/**
 * 置顶工作区按置顶时间倒序，其余按最后使用时间倒序：
 * 取「该工作区下最近一次对话活动时间」与「本机最近一次选中时间」的较大值；
 * 两者都为空时，当前默认工作区优先，再按名称字母序排列。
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
