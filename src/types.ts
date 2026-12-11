import type { DataTranslationKey } from './i18n/keys';

export type ProviderId = string;

/**
 * Text that is resolved at render time. `{ key }` is a translation key resolved against the current
 * language, `{ text }` is raw data (commands, file contents, provider messages) that is never
 * translated. Persisted timeline items only ever hold these shapes, so switching language re-renders
 * old items correctly.
 */
export type LocalizedText =
  | { key: DataTranslationKey; params?: Record<string, string | number> }
  | { text: string };

/** One labeled block of tool input / output. */
export type ToolSection = { label?: LocalizedText; value: LocalizedText };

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
export type ModeOption = Option & { icon?: string; colorTier?: string };

export type Provider = {
  id: ProviderId;
  name: string;
  models: Option[];
  thinking: Option[];
  modes: ModeOption[];
  defaultModeId?: string | null;
  defaultThinkingByModel?: Record<string, string>;
  thinkingByModel?: Record<string, Option[]>;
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
  /** 上传任务阶段；进度只用于本地读取，SDK 网络传输阶段保持不确定态。 */
  uploadStatus?: 'pending' | 'reading' | 'uploading' | 'uploaded' | 'error';
  /** 0..1 的本地文件读取进度；不是网络传输百分比。 */
  progress?: number;
  uploadError?: string;
  /** SDK 成功返回的远端 file.upload.response 元数据。 */
  uploaded?: {
    id: string;
    fileName: string;
    mimeType: string;
    size: number;
    path: string;
  };
};

export type ToolKind = 'read' | 'edit' | 'shell' | 'search' | 'web' | 'todo' | 'other';

/**
 * 该条目覆盖的服务端 timeline seq 范围（同一 epoch）。直播合并出来的条目记录自己覆盖的
 * 分片范围，projected 行（seqStart..seqEnd / sourceSeqRanges）到来时按范围对齐，
 * retirements 也按这个范围删除条目。
 */
export type SeqRange = { epoch: string; start: number; end: number };

type ItemBase = { id: string; createdAt: number; seqRange?: SeqRange };

export type UserItem = ItemBase & {
  kind: 'user';
  text: string;
  messageId?: string;
  clientMessageId?: string;
  attachments?: Attachment[];
  queued?: boolean;
  sendStatus?: 'sending' | 'sent' | 'failed';
  /** Stable code (never translated text) so the cache stays language-neutral. */
  sendError?: SendErrorCode;
};

export type AssistantItem = ItemBase & {
  kind: 'assistant';
  text: string;
  /** 服务端 assistant_message 的 messageId（同时作为条目 id）。 */
  messageId?: string;
  streaming?: boolean;
  turnId?: string;
};

export type ThinkingItem = ItemBase & {
  kind: 'thinking';
  text: string;
  done: boolean;
  durationMs?: number;
  turnId?: string;
};

export type SendErrorCode =
  | 'host_offline'
  | 'conversation_not_found'
  | 'send_already_in_progress'
  | 'attachment_upload_canceled'
  | 'agent_create_failed'
  | 'workspace_missing'
  | 'provider_unavailable'
  | 'send_failed';

export type ToolItem = ItemBase & {
  kind: 'tool';
  tool: ToolKind;
  title: LocalizedText;
  input?: ToolSection[];
  output?: ToolSection[];
  status: 'running' | 'done' | 'error';
  /** input / output 超过缓存阈值被截断保存。 */
  truncated?: boolean;
};

export type PermissionItem = ItemBase & {
  kind: 'permission';
  title: LocalizedText;
  tool: ToolKind;
  /** Raw tool input / output preview; never translated. */
  detail: string;
  status: 'pending' | 'allowed' | 'denied';
};

export type TurnEndItem = ItemBase & {
  kind: 'turn_end';
  status: 'completed' | 'canceled' | 'failed';
  durationMs?: number;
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
  /** Local draft identity retained after daemon assigns the conversation its canonical agent ID. */
  localDraftId?: string;
  /** Stable retry key used only while the daemon agent has not yet been created. */
  creationKey?: string;
  items: TimelineItem[];
};
