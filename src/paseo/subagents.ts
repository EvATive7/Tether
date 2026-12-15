import type { ProviderSubagentDescriptorPayload } from '@getpaseo/protocol/messages';
import type { Conversation, ToolItem } from '@/types';

export type ProviderChild = ProviderSubagentDescriptorPayload;

export function drawerConversations(conversations: Record<string, Conversation>, hostId: string, workspaceId?: string) {
  return Object.values(conversations).filter((cv) => !cv.parentId && cv.hostId === hostId && cv.workspaceId === workspaceId);
}

export function childConversations(conversations: Record<string, Conversation>, parentId: string) {
  const parent = conversations[parentId];
  if (!parent) return [];
  return Object.values(conversations).filter((cv) => cv.hostId === parent.hostId && cv.parentId === parentId)
    .sort((a, b) => b.updatedAt - a.updatedAt);
}

export function childStatus(child: Conversation) {
  return child.status === 'idle' ? child.childStatus ?? 'idle' : child.status;
}

export function canArchiveChild(child: Conversation) {
  const status = childStatus(child);
  return !!child.parentId && !child.childHasWork && (status === 'idle' || status === 'closed' || status === 'error');
}

export function subagentCounts(children: Conversation[], tools: ProviderChild[]) {
  const total = children.length + tools.length;
  if (!total) return null;
  const running = children.filter((cv) => childStatus(cv) === 'running').length
    + tools.filter((tool) => tool.status === 'running').length;
  return { total, running };
}

export function linkedSubagent(tool: ToolItem, tools: ProviderChild[]) {
  return tool.subagent && tool.callId ? tools.find((child) => child.toolCallId === tool.callId) : undefined;
}
