import type { PaseoAgent, PaseoApi, PaseoWorkspace } from '@getpaseo/client';

import type { FileKind } from '../files/format';
import type { Conversation, Provider, TimelineItem } from '@/types';
import type { uploadAttachment } from './attachment-upload';
import type { CachedCursor, TetherCache } from './cache';
import type { HostConnectionSnapshot, PaseoConnectionPool } from './connection-pool';
import type { MobileDaemonClient } from './sdk';

export type DirectoryFeed = {
  workspaces: PaseoWorkspace[];
  agents: PaseoAgent[];
};

/** Read-only workspace directory listing. */
export type WorkspaceDirectoryListing = {
  path: string;
  entries: { name: string; path: string; kind: 'file' | 'directory'; size: number; modifiedAt: string }[];
};

/** Workspace file result matching DaemonClient.readFile without revision. */
export type WorkspaceFileRead = {
  bytes: Uint8Array;
  kind: FileKind;
  mime: string;
  size: number;
  path: string;
  modifiedAt: string;
};

export type PendingTimelineWrite = {
  cursor: CachedCursor;
  changes: Map<string, TimelineItem>;
  snapshot?: TimelineItem[];
  conversation: Conversation;
};

export type ActiveSend = {
  controller: AbortController;
  phase: 'reading' | 'uploading' | 'sending';
  createdAgent: boolean;
};

/** Pending live chunks for a single applyTimelineItems call per conversation. */
export type LiveTimelineBuffer = {
  items: TimelineItem[];
  cancel: (() => void) | null;
};

export type HostSync = {
  api: PaseoApi;
  client: MobileDaemonClient;
  subscriptions: Map<string, () => void>;
  cursors: Map<string, CachedCursor>;
  workspaces: PaseoWorkspace[];
  agents: Map<string, PaseoAgent>;
  providers: Provider[];
  directoryAgentDeltas: Map<string, PaseoAgent | null>;
  directoryWorkspaceDeltas: Map<string, PaseoWorkspace | null>;
  directoryPromise: Promise<DirectoryFeed> | null;
  directoryReady: boolean;
  lastDirectoryGeneration: number | null;
  profileRequest?: symbol;
  reconnectPending: boolean;
  activeTurns: Map<string, { id?: string; startedAt: number }>;
  sendControllers: Map<string, ActiveSend>;
  timelineRefetches: Map<string, Promise<void>>;
  pendingWrites: Map<string, PendingTimelineWrite>;
  persistTimer: ReturnType<typeof setTimeout> | null;
  persistPromise: Promise<void>;
};

export type HostSyncRequest = { snapshot: HostConnectionSnapshot; dirty: boolean; running: Promise<void> | null };

export type DataRuntimeDependencies = {
  pool: Pick<PaseoConnectionPool, 'start' | 'getSnapshot' | 'getClient' | 'subscribe' | 'setFocusedAgent'>;
  openCache?: () => Promise<TetherCache>;
  createApi?: (client: MobileDaemonClient) => PaseoApi;
  uploadAttachment?: typeof uploadAttachment;
  now?: () => number;
  uuid?: () => string;
  /** Schedule a cancellable live flush via setTimeout(16ms) by default. */
  scheduleFlush?: (callback: () => void) => () => void;
  /** Schedule cancellable startup warmup via setTimeout(delayMs) by default. */
  scheduleTask?: (callback: () => void, delayMs: number) => () => void;
};

/** Resolve mutable resources at call time, including after reconnects and cache hydration. */
export interface RuntimeContext {
  getCache(): TetherCache | null;
  getHost(hostId: string): HostSync | undefined;
  getClient: DataRuntimeDependencies['pool']['getClient'];
  hostIdFor(host: HostSync): string;
  isStopped(): boolean;
  now(): number;
}
