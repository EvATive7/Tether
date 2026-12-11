import type {
  PaseoAgent,
  PaseoProviderSnapshotResult,
  PaseoWorkspace,
} from '@getpaseo/client';
import type { AgentPermissionRequest, AgentTimelineItem, ToolCallTimelineItem } from '@getpaseo/protocol/agent-types';

import { getParentAgentIdFromLabels } from '@getpaseo/protocol/agent-labels';

import type { AgentConfig, Conversation, Host, Option, Provider, TimelineItem, Workspace } from '@/types';

export function mapWorkspace(hostId: string, workspace: PaseoWorkspace): Workspace {
  return {
    id: workspace.id,
    hostId,
    name: workspace.name,
    path: workspace.workspaceDirectory ?? workspace.projectRootPath,
  };
}

export function mapHost(
  serverId: string,
  displayName: string,
  relay: string,
  online: boolean,
  path?: string,
): Host {
  return {
    id: serverId,
    name: displayName,
    platform: platformForPath(path),
    online,
    relay,
  };
}

export function mapProviders(snapshot: PaseoProviderSnapshotResult): Provider[] {
  return snapshot.entries
    .filter((entry) => entry.enabled !== false && entry.status !== 'unavailable')
    .map((entry) => {
      const models = (entry.models ?? [])
        .filter((model) => model.isSelectable !== false)
        .map((model) => ({
          id: model.id,
          name: model.label,
          ...(model.description ? { description: model.description } : {}),
        }));
      const thinking = uniqueOptions(
        (entry.models ?? []).flatMap((model) => model.thinkingOptions ?? []).map(option => ({
          id: option.id,
          name: option.label,
          ...(option.description ? { description: option.description } : {}),
        })),
      );
      const modes = (entry.modes ?? []).map((mode) => ({
        id: mode.id,
        name: mode.label,
        ...(mode.description ? { description: mode.description } : {}),
      }));
      return {
        id: entry.provider,
        name: entry.label ?? entry.provider,
        models,
        thinking,
        modes,
      };
    })
    .filter((provider) => provider.models.length > 0);
}

export function isVisibleAgent(agent: PaseoAgent, workspaceId: string): boolean {
  if (agent.workspaceId !== workspaceId || agent.archivedAt || agent.background || agent.internal) {
    return false;
  }
  return getParentAgentIdFromLabels(agent.labels) === null;
}

export function mapAgentConversation(
  hostId: string,
  workspaceId: string,
  agent: PaseoAgent,
  provider: Provider | undefined,
  items: TimelineItem[] = [],
): Conversation {
  const config = mapAgentConfig(agent, provider);
  const updatedAt = Date.parse(agent.updatedAt) || Date.now();
  const permissionItems = agent.pendingPermissions.map((request) => mapPermissionItem(request));
  return {
    id: agent.id,
    hostId,
    workspaceId,
    title: agent.title?.trim() || '新对话',
    config,
    updatedAt,
    status: agent.pendingPermissions.length > 0 ? 'permission' : agent.status === 'running' ? 'running' : 'idle',
    items: [...items, ...permissionItems],
  };
}

export function mapPermissionItem(request: AgentPermissionRequest, createdAt = Date.now()): TimelineItem {
  return {
    kind: 'permission',
    id: `permission:${request.id}`,
    createdAt,
    title: request.title ?? request.name,
    tool: toolKind(request.kind),
    detail: request.description ?? JSON.stringify(request.input ?? request.detail ?? {}),
    status: 'pending',
  };
}

export function mapTimelineItem(
  item: AgentTimelineItem,
  timestamp: string,
  epoch: string,
  seq: number,
  index = 0,
): TimelineItem | null {
  const createdAt = Date.parse(timestamp) || Date.now();
  const id = timelineItemId(item, epoch, seq, index);
  switch (item.type) {
    case 'user_message':
      return {
        kind: 'user',
        id,
        createdAt,
        text: item.text,
        ...(item.messageId ? { messageId: item.messageId } : {}),
        ...(item.clientMessageId ? { clientMessageId: item.clientMessageId } : {}),
        ...(item.images ? {
          attachments: item.images.map((image) => ({
            id: image.id,
            kind: 'image' as const,
            name: image.fileName,
            uri: image.path,
            mimeType: image.mimeType,
            size: image.size,
            progress: 1,
          })),
        } : {}),
      };
    case 'assistant_message':
      return { kind: 'assistant', id, createdAt, text: item.text };
    case 'reasoning':
      return { kind: 'thinking', id, createdAt, text: item.text, done: true };
    case 'tool_call':
      return mapToolCall(item, id, createdAt);
    case 'error':
      return { kind: 'assistant', id, createdAt, text: item.message };
    case 'notification':
      return { kind: 'assistant', id, createdAt, text: item.message };
    default:
      return null;
  }
}

export function mergeTimelineItems(
  current: TimelineItem[],
  incoming: TimelineItem[],
  direction: 'tail' | 'before' | 'after' = 'after',
): TimelineItem[] {
  const result = [...current];
  const indexByIdentity = new Map<string, number>();
  const reindex = () => {
    indexByIdentity.clear();
    for (let index = 0; index < result.length; index += 1) {
      for (const identity of itemIdentities(result[index]!)) indexByIdentity.set(identity, index);
    }
  };
  reindex();
  const ordered = direction === 'before' ? [...incoming].reverse() : incoming;
  for (const next of ordered) {
    const existingIndex = itemIdentities(next)
      .map((identity) => indexByIdentity.get(identity))
      .find((index) => index !== undefined);
    if (existingIndex !== undefined) {
      result[existingIndex] = mergeStableItem(result[existingIndex]!, next);
    } else if (direction === 'before') {
      result.unshift(next);
    } else {
      result.push(next);
    }
    reindex();
  }
  return result;
}

function mapAgentConfig(agent: PaseoAgent, provider: Provider | undefined): AgentConfig {
  const modelId = agent.model ?? provider?.models[0]?.id ?? '';
  const thinkingId = agent.effectiveThinkingOptionId ?? agent.thinkingOptionId ?? provider?.thinking[0]?.id ?? '';
  const modeId = agent.currentModeId ?? provider?.modes[0]?.id ?? '';
  return { provider: agent.provider, modelId, thinkingId, modeId };
}

function mapToolCall(item: ToolCallTimelineItem, id: string, createdAt: number): TimelineItem {
  const detail = item.detail;
  const title = item.name || detail.type;
  const input = JSON.stringify(detail);
  const output = 'output' in detail && typeof detail.output === 'string' ? detail.output : undefined;
  return {
    kind: 'tool',
    id,
    createdAt,
    tool: toolKind(detail.type),
    title,
    input,
    ...(output ? { output } : {}),
    status: item.status === 'running' ? 'running' : item.status === 'completed' ? 'done' : 'error',
  };
}

function timelineItemId(item: AgentTimelineItem, epoch: string, seq: number, index: number): string {
  if (item.type === 'user_message' && (item.clientMessageId || item.messageId)) {
    return item.clientMessageId ?? item.messageId!;
  }
  if (item.type === 'assistant_message' && item.messageId) return item.messageId;
  if (item.type === 'tool_call') return `tool:${item.callId}`;
  return `${epoch}:${seq}:${index}`;
}

function itemIdentities(item: TimelineItem): string[] {
  if (item.kind !== 'user') return [item.id];
  return [item.id, ...(item.messageId ? [`message:${item.messageId}`] : []), ...(item.clientMessageId ? [`client:${item.clientMessageId}`] : [])];
}

function mergeStableItem(previous: TimelineItem, next: TimelineItem): TimelineItem {
  if (JSON.stringify(previous) === JSON.stringify(next)) return previous;
  return { ...next, id: previous.id, createdAt: previous.createdAt } as TimelineItem;
}

function uniqueOptions(options: Option[]): Option[] {
  const seen = new Set<string>();
  return options.filter((option) => {
    if (seen.has(option.id)) return false;
    seen.add(option.id);
    return true;
  });
}

function toolKind(type: string): 'read' | 'edit' | 'shell' | 'search' | 'web' | 'todo' | 'other' {
  if (type === 'shell') return 'shell';
  if (type === 'read') return 'read';
  if (type === 'edit' || type === 'write') return 'edit';
  if (type === 'search') return 'search';
  if (type === 'fetch') return 'web';
  return 'other';
}

function platformForPath(path?: string): Host['platform'] {
  if (path && /^[A-Za-z]:[\\/]/.test(path)) return 'windows';
  if (path?.startsWith('/Users/')) return 'mac';
  return 'linux';
}
