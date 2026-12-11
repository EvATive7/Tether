import type {
  PaseoAgent,
  PaseoWorkspace,
} from '@getpaseo/client';
import type {
  AgentPermissionRequest,
  AgentTimelineItem,
  ProviderSnapshotEntry,
  ToolCallDetail,
  ToolCallTimelineItem,
} from '@getpaseo/protocol/agent-types';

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

export function mapProviders(snapshot: { entries: readonly ProviderSnapshotEntry[] }): Provider[] {
  return snapshot.entries
    .filter((entry) => entry.enabled !== false && entry.status !== 'unavailable')
    .map((entry) => {
      const selectableModels = (entry.models ?? []).filter((model) => model.isSelectable !== false);
      const models = selectableModels.map((model) => ({
        id: model.id,
        name: model.label,
        ...(model.description ? { description: model.description } : {}),
      }));
      const thinking = uniqueOptions(
        selectableModels.flatMap((model) => model.thinkingOptions ?? []).map((option) => ({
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
      const thinkingByModel = Object.fromEntries(
        selectableModels.map((model) => [model.id, (model.thinkingOptions ?? []).map((option) => ({
          id: option.id,
          name: option.label,
          ...(option.description ? { description: option.description } : {}),
        }))]),
      );
      const defaultThinkingByModel = Object.fromEntries(
        selectableModels.flatMap((model) => {
          const defaultId = model.defaultThinkingOptionId
            ?? model.thinkingOptions?.find((option) => option.isDefault)?.id;
          return defaultId ? [[model.id, defaultId] as const] : [];
        }),
      );
      return {
        id: entry.provider,
        name: entry.label ?? entry.provider,
        models,
        thinking,
        modes,
        ...(entry.defaultModeId !== undefined ? { defaultModeId: entry.defaultModeId } : {}),
        ...(Object.keys(defaultThinkingByModel).length > 0 ? { defaultThinkingByModel } : {}),
        ...(Object.keys(thinkingByModel).length > 0 ? { thinkingByModel } : {}),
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
  const permissionItems = agent.pendingPermissions.map((request) => {
    const previous = items.find((item) => item.id === `permission:${request.id}`);
    return previous?.kind === 'permission'
      ? mergeStableItem(previous, mapPermissionItem(request, previous.createdAt))
      : mapPermissionItem(request, updatedAt);
  });
  const withoutPendingDuplicates = items.filter(
    (item) => item.kind !== 'permission' || !agent.pendingPermissions.some((request) => item.id === `permission:${request.id}`),
  );
  return {
    id: agent.id,
    hostId,
    workspaceId,
    title: agent.title?.trim() || '新对话',
    config,
    updatedAt,
    status: agent.pendingPermissions.length > 0 ? 'permission' : agent.status === 'running' ? 'running' : 'idle',
    items: [...withoutPendingDuplicates, ...permissionItems],
  };
}

export function mapPermissionItem(request: AgentPermissionRequest, createdAt = Date.now()): TimelineItem {
  return {
    kind: 'permission',
    id: `permission:${request.id}`,
    createdAt,
    title: request.title ?? request.name,
    tool: toolKind(request.kind),
    detail: request.description ?? formatPermissionInput(request),
    status: 'pending',
  };
}

export function mapTimelineItem(
  item: AgentTimelineItem,
  timestamp: string,
  epoch: string,
  seq: number,
  options: { live?: boolean } = {},
): TimelineItem | null {
  const createdAt = Date.parse(timestamp) || Date.now();
  const id = timelineItemId(item, epoch, seq);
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
            mimeType: image.mimeType,
            size: image.size,
            uploadStatus: 'uploaded' as const,
            progress: 1,
            uploaded: {
              id: image.id,
              fileName: image.fileName,
              mimeType: image.mimeType,
              size: image.size,
              path: image.path,
            },
          })),
        } : {}),
      };
    case 'assistant_message':
      return { kind: 'assistant', id, createdAt, text: item.text };
    case 'reasoning':
      return { kind: 'thinking', id, createdAt, text: item.text, done: !options.live };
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

export function mapAgentConfig(agent: PaseoAgent, provider: Provider | undefined): AgentConfig {
  const modelId = agent.model ?? provider?.models[0]?.id ?? '';
  const thinkingId = agent.effectiveThinkingOptionId
    ?? agent.thinkingOptionId
    ?? provider?.defaultThinkingByModel?.[modelId]
    ?? provider?.thinking[0]?.id
    ?? '';
  const defaultMode = provider?.defaultModeId;
  const modeId = agent.currentModeId
    ?? (defaultMode && provider?.modes.some((mode) => mode.id === defaultMode) ? defaultMode : provider?.modes[0]?.id)
    ?? '';
  return { provider: agent.provider, modelId, thinkingId, modeId };
}

function mapToolCall(item: ToolCallTimelineItem, id: string, createdAt: number): TimelineItem {
  const presentation = presentToolDetail(item.detail, item.name);
  const error = item.status === 'failed' ? formatError(item.error) : undefined;
  return {
    kind: 'tool',
    id,
    createdAt,
    tool: toolKind(item.detail.type),
    title: presentation.title,
    ...(presentation.input ? { input: presentation.input } : {}),
    ...(error || presentation.output ? { output: error ?? presentation.output } : {}),
    status: item.status === 'running' ? 'running' : item.status === 'completed' ? 'done' : 'error',
  };
}

function presentToolDetail(detail: ToolCallDetail, fallbackName: string): { title: string; input?: string; output?: string } {
  switch (detail.type) {
    case 'shell':
      return {
        title: `运行 ${firstLine(detail.command)}`,
        input: [detail.cwd ? `目录：${detail.cwd}` : '', `$ ${detail.command}`].filter(Boolean).join('\n'),
        output: detail.output,
      };
    case 'read':
      return {
        title: `读取 ${detail.filePath}`,
        input: detail.offset !== undefined || detail.limit !== undefined
          ? `范围：${detail.offset ?? 0} + ${detail.limit ?? '全部'}`
          : undefined,
        output: detail.content,
      };
    case 'edit':
      return {
        title: `编辑 ${detail.filePath}`,
        input: detail.unifiedDiff ?? joinSections([
          ['原内容', detail.oldString],
          ['新内容', detail.newString],
        ]),
      };
    case 'write':
      return { title: `写入 ${detail.filePath}`, input: detail.content };
    case 'search':
      return {
        title: `搜索 ${detail.query}`,
        input: detail.toolName ? `方式：${detail.toolName}` : undefined,
        output: detail.content
          ?? (detail.webResults?.map((result) => `${result.title}\n${result.url}`).join('\n\n'))
          ?? detail.filePaths?.join('\n')
          ?? countSummary(detail.numFiles, detail.numMatches),
      };
    case 'fetch':
      return {
        title: `获取 ${detail.url}`,
        input: detail.prompt,
        output: detail.result ?? [detail.code ? `状态：${detail.code} ${detail.codeText ?? ''}`.trim() : '', detail.bytes ? `${detail.bytes} bytes` : ''].filter(Boolean).join('\n'),
      };
    case 'worktree_setup':
      return {
        title: `准备工作树 ${detail.branchName}`,
        input: detail.worktreePath,
        output: [detail.log, ...detail.commands.map((command) => `$ ${command.command}\n${command.log}`)].filter(Boolean).join('\n\n'),
      };
    case 'sub_agent':
      return {
        title: detail.description || detail.subAgentType || '子代理任务',
        input: detail.childSessionId ? `会话：${detail.childSessionId}` : undefined,
        output: detail.log ?? detail.actions?.map((action) => `${action.toolName}${action.summary ? `：${action.summary}` : ''}`).join('\n'),
      };
    case 'plain_text':
      return { title: detail.label || fallbackName || '工具', input: detail.text };
    case 'plan':
      return { title: '更新计划', input: detail.text };
    case 'unknown':
      return { title: fallbackName || '未知工具', input: '此 Provider 返回了当前客户端尚不支持展示的工具输入。' };
  }
}

function timelineItemId(item: AgentTimelineItem, epoch: string, seq: number): string {
  if (item.type === 'user_message' && (item.clientMessageId || item.messageId)) {
    return item.clientMessageId ?? item.messageId!;
  }
  if (item.type === 'assistant_message' && item.messageId) return item.messageId;
  if (item.type === 'tool_call') return `tool:${item.callId}`;
  if (item.type === 'plugin') return `plugin:${item.pluginId}:${item.id}`;
  return `${epoch}:${seq}`;
}

function itemIdentities(item: TimelineItem): string[] {
  if (item.kind !== 'user') return [item.id];
  return [item.id, ...(item.messageId ? [`message:${item.messageId}`] : []), ...(item.clientMessageId ? [`client:${item.clientMessageId}`] : [])];
}

function mergeStableItem(previous: TimelineItem, next: TimelineItem): TimelineItem {
  if (JSON.stringify(previous) === JSON.stringify(next)) return previous;
  if (previous.kind === 'user' && next.kind === 'user') {
    return {
      ...next,
      ...(next.attachments === undefined && previous.attachments ? { attachments: previous.attachments } : {}),
      ...(previous.sendStatus && next.sendStatus === undefined ? { sendStatus: previous.sendStatus } : {}),
      ...(next.sendStatus === 'sending' || next.sendStatus === 'sent'
        ? {}
        : next.sendError ?? previous.sendError ? { sendError: next.sendError ?? previous.sendError } : {}),
      id: previous.id,
      createdAt: previous.createdAt,
    };
  }
  return { ...next, id: previous.id, createdAt: previous.createdAt } as TimelineItem;
}

function formatPermissionInput(request: AgentPermissionRequest): string {
  if (request.detail) {
    const detail = presentToolDetail(request.detail, request.name);
    return [detail.input, detail.output].filter(Boolean).join('\n\n') || detail.title;
  }
  if (!request.input) return request.name;
  const lines = Object.entries(request.input).flatMap(([key, value]) => {
    if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') return [`${key}：${String(value)}`];
    return [];
  });
  return lines.join('\n') || request.name;
}

function formatError(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === 'string') return error;
  return '工具执行失败';
}

function firstLine(value: string): string {
  return value.split(/\r?\n/, 1)[0]?.trim() || '命令';
}

function joinSections(sections: [string, string | undefined][]): string | undefined {
  const value = sections.flatMap(([label, content]) => content ? [`${label}：\n${content}`] : []).join('\n\n');
  return value || undefined;
}

function countSummary(files?: number, matches?: number): string | undefined {
  if (files === undefined && matches === undefined) return undefined;
  return `找到 ${matches ?? 0} 个匹配，涉及 ${files ?? 0} 个文件`;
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
  if (type === 'plan') return 'todo';
  return 'other';
}

function platformForPath(path?: string): Host['platform'] {
  if (path && /^[A-Za-z]:[\\/]/.test(path)) return 'windows';
  if (path?.startsWith('/Users/')) return 'mac';
  return 'linux';
}
