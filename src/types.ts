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
  /** Upload phase. Measure only local reads and leave SDK network transfer indeterminate. */
  uploadStatus?: 'pending' | 'reading' | 'uploading' | 'uploaded' | 'error';
  /** Local read progress from 0 to 1. Network progress is unavailable. */
  progress?: number;
  uploadError?: string;
  /** Remote file.upload.response metadata returned on success. */
  uploaded?: {
    id: string;
    fileName: string;
    mimeType: string;
    size: number;
    path: string;
  };
};

export type ToolKind = 'read' | 'edit' | 'shell' | 'search' | 'web' | 'todo' | 'other';

/** Diff line. Exclude @@ hunk headers from counts and prefer new line numbers. */
export type DiffLine = {
  kind: 'add' | 'del' | 'ctx' | 'hunk';
  text: string;
  oldNo?: number;
  newNo?: number;
};

/** Raw line diff for edit and write tools. */
export type DiffSummary = {
  lines: DiffLine[];
  added: number;
  removed: number;
  truncated?: boolean;
};

/**
 * Server sequence coverage within one epoch. Merged live items track their chunk ranges
 * for alignment with projected seqStart..seqEnd and sourceSeqRanges.
 * Retirements use the same ranges to remove items.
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
  /** Render turn failures and timeline errors as cards outside the final answer. */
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
  subagent?: boolean;
  provider?: string;
  finishedAt?: number;
  title: LocalizedText;
  input?: ToolSection[];
  output?: ToolSection[];
  status: 'running' | 'done' | 'error' | 'canceled';
  /** Input or output truncated at the cache limit. */
  truncated?: boolean;
  /** Line diff for edits or writes. Omit duplicate plain-text input when present. */
  diff?: DiffSummary;
  /** Lightweight tool row shared by active and completed compaction. */
  compaction?: boolean;
  /** Raw automatic or manual compaction trigger. */
  compactionTrigger?: 'auto' | 'manual';
  /** Raw token count before compaction. */
  compactionPreTokens?: number;
};

export type PermissionRequestKind = 'tool' | 'plan' | 'question' | 'mode' | 'other';

export type PermissionQuestionOption = { label: string; description?: string };

/** Raw ask_user question. Its header keys the answer. */
export type PermissionQuestion = {
  question: string;
  header: string;
  options: PermissionQuestionOption[];
  multiSelect: boolean;
  allowOther: boolean;
  placeholder?: string;
  allowEmpty: boolean;
  /** Raw deny or skip label. */
  dismissLabel?: string;
};

/** Request actions such as implement and dismiss in plan mode. */
export type PermissionAction = {
  id: string;
  label: string;
  behavior: 'allow' | 'deny';
  variant?: 'primary' | 'secondary' | 'danger';
};

/** Approval decision sent to the daemon. Only questions carry answers. */
export type PermissionDecision = {
  behavior: 'allow' | 'deny';
  /** Selected action ID for requests with custom buttons. */
  actionId?: string;
  /** Question answers keyed by header. */
  answers?: Record<string, string>;
};

export type PermissionItem = ItemBase & {
  kind: 'permission';
  title: LocalizedText;
  tool: ToolKind;
  /** Raw tool input / output preview; never translated. */
  detail: string;
  status: 'pending' | 'allowed' | 'denied' | 'resolved';
  /** Show question cards for questions and permission dialogs otherwise. */
  requestKind?: PermissionRequestKind;
  /** Omit invalid ask_user questions to fall back to a permission dialog. */
  questions?: PermissionQuestion[];
  /** Protocol actions such as implement and dismiss in plan mode. */
  actions?: PermissionAction[];
  /** Raw deny or skip label. */
  dismissLabel?: string;
  /** Answers by header for the collapsed view. */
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

/** Pass long temporary text through the store to keep it out of selection URLs. */
export type SelectTextDraft = { text: string; mono: boolean };

/** Percentage basis for displaying provider quotas. */
export type QuotaDisplay = 'used' | 'remaining';

/** Behavior for sends during an active run, configured via settings.sendBehavior. */
export type SendBehavior = 'queue' | 'steer' | 'interrupt';

/** Local mirror of a message in the daemon's outgoing queue. */
export type QueuedMessage = {
  id: string;
  text: string;
  /** Restore uploaded attachments on withdrawal for editing without reuploading. */
  attachments: Attachment[];
  state: 'queued' | 'dispatching';
  /** Only messages sent by the local user can be edited or deleted. Agent messages are excluded. */
  editable: boolean;
};

/** Raw usage reported by the agent, mirroring AgentUsage. */
export type AgentUsage = {
  inputTokens?: number;
  cachedInputTokens?: number;
  outputTokens?: number;
  totalCostUsd?: number;
  contextWindowMaxTokens?: number;
  contextWindowUsedTokens?: number;
};

export type UsageTone = 'default' | 'ok' | 'warning' | 'danger';

/** Raw provider quota window. */
export type ProviderUsageWindow = {
  id: string;
  label: string;
  shortLabel?: string;
  usedPct?: number | null;
  remainingPct?: number | null;
  resetsAt?: string | null;
  tone?: UsageTone;
};

/** Raw provider quota without localization. */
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
  parentId?: string;
  /** Chat status alone cannot distinguish initializing, closed and failed children. */
  childStatus?: import('@getpaseo/client').PaseoAgent['status'];
  childHasWork?: boolean;
  /** Local draft identity retained after daemon assigns the conversation its canonical agent ID. */
  localDraftId?: string;
  /** Stable retry key used only while the daemon agent has not yet been created. */
  creationKey?: string;
  launch?: AgentLaunch;
  items: TimelineItem[];
  /** Latest reported context and cost usage. Kept in memory only. */
  usage?: AgentUsage;
  /** Raw snapshot error for error status or unavailable provider. */
  agentError?: { message?: string; providerUnavailable?: boolean };
};
