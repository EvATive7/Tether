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
  pinnedAt?: string | null;
};

export type Option = { id: string; name: string; description?: string };
export type ModeOption = Option & { icon?: string; colorTier?: string };

export type Provider = {
  id: ProviderId;
  name: string;
  iconSvg?: string;
  models: Option[];
  thinking: Option[];
  modes: ModeOption[];
  defaultModeId?: string | null;
  defaultThinkingByModel?: Record<string, string>;
  thinkingByModel?: Record<string, Option[]>;
};

/** Creation-only profile settings. Never written to preferences or conversation metadata. */
export type AgentLaunch = {
  options?: Record<string, unknown>;
  systemPrompt?: string;
};

export type AgentProfile = {
  id: string;
  name: string;
  provider: ProviderId;
  modelId?: string;
  modeId?: string;
  thinkingId?: string;
  launch?: AgentLaunch;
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

/** 文件改动的单行；`hunk` 是 `@@ … @@` 头（不计入 added / removed）。行号优先显示新行号。 */
export type DiffLine = {
  kind: 'add' | 'del' | 'ctx' | 'hunk';
  text: string;
  oldNo?: number;
  newNo?: number;
};

/** 编辑 / 写入工具的逐行 diff（原始数据，不翻译）。 */
export type DiffSummary = {
  lines: DiffLine[];
  added: number;
  removed: number;
  truncated?: boolean;
};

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
  turnId?: string;
  continuesTimelineTurn?: boolean;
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
  notification?: 'info' | 'warning' | 'error';
  /** The server may reuse a message ID across separate text segments. */
  messageId?: string;
  streaming?: boolean;
  turnId?: string;
  /** 本轮失败信息 / timeline 里的 error 条目：渲染成错误卡片，不算最终回答。 */
  error?: true;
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
  turnId?: string;
  callId?: string;
  provider?: string;
  finishedAt?: number;
  title: LocalizedText;
  input?: ToolSection[];
  output?: ToolSection[];
  status: 'running' | 'done' | 'error' | 'canceled';
  /** input / output 超过缓存阈值被截断保存。 */
  truncated?: boolean;
  /** 编辑 / 写入工具的逐行 diff；有 diff 时不再重复生成 input 纯文本。 */
  diff?: DiffSummary;
  /** 上下文压缩复用的轻量 tool 行（loading / completed 两态共用一行）。 */
  compaction?: boolean;
  /** 压缩触发方式（协议原始数据）：自动 / 手动。 */
  compactionTrigger?: 'auto' | 'manual';
  /** 压缩前的 token 数（协议原始数据）。 */
  compactionPreTokens?: number;
};

export type PermissionRequestKind = 'tool' | 'plan' | 'question' | 'mode' | 'other';

export type PermissionQuestionOption = { label: string; description?: string };

/** ask_user 类请求的单个问题；全是原始数据，`answers` 的 key 用 `header`。 */
export type PermissionQuestion = {
  question: string;
  header: string;
  options: PermissionQuestionOption[];
  multiSelect: boolean;
  allowOther: boolean;
  placeholder?: string;
  allowEmpty: boolean;
  /** 拒绝 / 跳过按钮的文案（协议原始数据）。 */
  dismissLabel?: string;
};

/** 计划模式等请求自带的按钮（implement / dismiss 之类）。 */
export type PermissionAction = {
  id: string;
  label: string;
  behavior: 'allow' | 'deny';
  variant?: 'primary' | 'secondary' | 'danger';
};

/** 回给 daemon 的审批决定；`answers` 只在 question 请求上出现。 */
export type PermissionDecision = {
  behavior: 'allow' | 'deny';
  /** 请求自带 actions 时选中的按钮 id。 */
  actionId?: string;
  /** question 请求的答案：`{ [header]: string }`。 */
  answers?: Record<string, string>;
};

export type PermissionItem = ItemBase & {
  kind: 'permission';
  title: LocalizedText;
  tool: ToolKind;
  /** Raw tool input / output preview; never translated. */
  detail: string;
  status: 'pending' | 'allowed' | 'denied' | 'resolved';
  /** 请求类别；question 类走问答卡片，其余走普通权限框。 */
  requestKind?: PermissionRequestKind;
  /** ask_user 的问题列表（解析失败时省略，回退成普通权限框）。 */
  questions?: PermissionQuestion[];
  /** 协议自带的按钮（计划模式的 implement / dismiss 等）。 */
  actions?: PermissionAction[];
  /** 拒绝 / 跳过按钮的文案（协议原始数据）。 */
  dismissLabel?: string;
  /** 已回答问题的答案（`{ [header]: string }`），用于折叠展示。 */
  answers?: Record<string, string>;
};

export type TurnEndItem = ItemBase & {
  kind: 'turn_end';
  turnId?: string;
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

/** 选择文本页要显示的临时内容：长文本只经 store 中转，不进 URL 参数。 */
export type SelectTextDraft = { text: string; mono: boolean };

/** Provider 额度在界面上的百分比口径。 */
export type QuotaDisplay = 'used' | 'remaining';

/** Agent 运行中发送新消息时的行为（设置项 `settings.sendBehavior`）。 */
export type SendBehavior = 'queue' | 'steer' | 'interrupt';

/** 会话待发送队列里的一条消息（daemon 端队列的本地镜像）。 */
export type QueuedMessage = {
  id: string;
  text: string;
  /** 已上传的附件：编辑撤回时直接放回输入框，不重新上传。 */
  attachments: Attachment[];
  state: 'queued' | 'dispatching';
  /** 本机用户发的消息才能编辑 / 删除（agent 自己入队的消息不行）。 */
  editable: boolean;
};

/** Agent 上报的用量（协议 `AgentUsage` 的镜像，字段全是原始的）。 */
export type AgentUsage = {
  inputTokens?: number;
  cachedInputTokens?: number;
  outputTokens?: number;
  totalCostUsd?: number;
  contextWindowMaxTokens?: number;
  contextWindowUsedTokens?: number;
};

export type UsageTone = 'default' | 'ok' | 'warning' | 'danger';

/** 一个 Provider 的额度窗口（协议原始数据）。 */
export type ProviderUsageWindow = {
  id: string;
  label: string;
  shortLabel?: string;
  usedPct?: number | null;
  remainingPct?: number | null;
  resetsAt?: string | null;
  tone?: UsageTone;
};

/** 一个 Provider 的额度（协议原始数据，不翻译）。 */
export type ProviderQuota = {
  providerId: string;
  displayName: string;
  status: 'available' | 'unavailable' | 'error';
  planLabel?: string | null;
  windows: ProviderUsageWindow[];
  error?: string | null;
};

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
  launch?: AgentLaunch;
  items: TimelineItem[];
  /** 最近一次上报的上下文 / 成本用量（原始数据，不持久化）。 */
  usage?: AgentUsage;
  /** agent 快照里的错误态（原始数据）：status === 'error' 或 provider 不可用。 */
  agentError?: { message?: string; providerUnavailable?: boolean };
};
