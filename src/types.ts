export type ProviderId = string;

export type Host = {
  id: string;
  name: string;
  platform: 'windows' | 'mac' | 'linux';
  online: boolean;
  relay: string;
};

export type Workspace = {
  id: string;
  hostId: string;
  name: string;
  path: string;
};

export type Option = { id: string; name: string; description?: string };

export type Provider = {
  id: ProviderId;
  name: string;
  models: Option[];
  thinking: Option[];
  modes: Option[];
};

export type AgentConfig = {
  provider: ProviderId;
  modelId: string;
  thinkingId: string;
  modeId: string;
};

export type Attachment = {
  id: string;
  kind: 'image' | 'file';
  name: string;
  uri?: string;
  mimeType: string;
  size: number;
  width?: number;
  height?: number;
  /** 0..1，原型里模拟上传到电脑的进度 */
  progress?: number;
};

export type ToolKind = 'read' | 'edit' | 'shell' | 'search' | 'web' | 'todo' | 'other';

type ItemBase = { id: string; createdAt: number };

export type UserItem = ItemBase & {
  kind: 'user';
  text: string;
  messageId?: string;
  clientMessageId?: string;
  attachments?: Attachment[];
  queued?: boolean;
};

export type AssistantItem = ItemBase & { kind: 'assistant'; text: string; streaming?: boolean };

export type ThinkingItem = ItemBase & {
  kind: 'thinking';
  text: string;
  done: boolean;
  durationMs?: number;
};

export type ToolItem = ItemBase & {
  kind: 'tool';
  tool: ToolKind;
  title: string;
  input?: string;
  output?: string;
  status: 'running' | 'done' | 'error';
};

export type PermissionItem = ItemBase & {
  kind: 'permission';
  title: string;
  tool: ToolKind;
  detail: string;
  status: 'pending' | 'allowed' | 'denied';
};

export type TurnEndItem = ItemBase & {
  kind: 'turn_end';
  status: 'completed' | 'canceled' | 'failed';
  durationMs: number;
};

export type TimelineItem =
  | UserItem
  | AssistantItem
  | ThinkingItem
  | ToolItem
  | PermissionItem
  | TurnEndItem;

type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;
export type NewItem = DistributiveOmit<TimelineItem, 'id' | 'createdAt'>;

export type ConversationStatus = 'idle' | 'running' | 'permission';

export type Conversation = {
  id: string;
  hostId: string;
  workspaceId: string;
  title: string;
  config: AgentConfig;
  updatedAt: number;
  status: ConversationStatus;
  items: TimelineItem[];
};
