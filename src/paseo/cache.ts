import type { Conversation, Host, Provider, TimelineItem, Workspace } from '@/types';

export type SqliteValue = string | number | null;

export interface SqliteConnection {
  execAsync(sql: string): Promise<void>;
  runAsync(sql: string, params?: readonly SqliteValue[]): Promise<void>;
  getAllAsync<T>(sql: string, params?: readonly SqliteValue[]): Promise<T[]>;
  getFirstAsync<T>(sql: string, params?: readonly SqliteValue[]): Promise<T | null>;
  withExclusiveTransactionAsync(task: (connection: SqliteConnection) => Promise<void>): Promise<void>;
}

export type CachedCursor = {
  epoch: string;
  minSeq: number;
  maxSeq: number;
  hasOlder: boolean;
  hasNewer: boolean;
};

export type CacheSnapshot = {
  hosts: Host[];
  workspaces: Workspace[];
  providersByHost: Record<string, Provider[]>;
  conversations: Conversation[];
  cursors: Record<string, CachedCursor>;
  preferences: Record<string, unknown>;
};

type HostRow = { host_id: string; payload: string };
type WorkspaceRow = { workspace_id: string; payload: string };
type ProviderRow = { host_id: string; payload: string };
type ConversationRow = { conversation_id: string; payload: string };
type CursorRow = CachedCursor & { conversation_id: string };
type PreferenceRow = { preference_key: string; payload: string };

const DATABASE_VERSION = 1;

export class TetherCache {
  private constructor(private readonly db: SqliteConnection) {}

  static async open(connection: SqliteConnection): Promise<TetherCache> {
    const cache = new TetherCache(connection);
    await cache.migrate();
    return cache;
  }

  async hydrate(): Promise<CacheSnapshot> {
    const [hosts, workspaces, providers, conversations, cursors, preferences] = await Promise.all([
      this.db.getAllAsync<HostRow>('SELECT host_id, payload FROM cache_hosts ORDER BY host_id'),
      this.db.getAllAsync<WorkspaceRow>('SELECT workspace_id, payload FROM cache_workspaces ORDER BY workspace_id'),
      this.db.getAllAsync<ProviderRow>('SELECT host_id, payload FROM cache_providers ORDER BY host_id'),
      this.db.getAllAsync<ConversationRow>('SELECT conversation_id, payload FROM cache_conversations ORDER BY updated_at DESC'),
      this.db.getAllAsync<CursorRow>('SELECT conversation_id, epoch, min_seq AS minSeq, max_seq AS maxSeq, has_older AS hasOlder, has_newer AS hasNewer FROM cache_cursors'),
      this.db.getAllAsync<PreferenceRow>('SELECT preference_key, payload FROM cache_preferences'),
    ]);

    return {
      hosts: parseRows(hosts, (row) => parsePayload<Host>(row.payload, row.host_id)),
      workspaces: parseRows(workspaces, (row) => parsePayload<Workspace>(row.payload, row.workspace_id)),
      providersByHost: Object.fromEntries(
        providers.flatMap((row) => {
          const value = parsePayload<Provider[]>(row.payload, row.host_id);
          return value ? [[row.host_id, value] as const] : [];
        }),
      ),
      conversations: parseRows(conversations, (row) => parsePayload<Conversation>(row.payload, row.conversation_id)),
      cursors: Object.fromEntries(cursors.map((row) => [row.conversation_id, {
        epoch: row.epoch,
        minSeq: row.minSeq,
        maxSeq: row.maxSeq,
        hasOlder: Boolean(row.hasOlder),
        hasNewer: Boolean(row.hasNewer),
      }])),
      preferences: Object.fromEntries(
        preferences.flatMap((row) => {
          const value = parsePayload<unknown>(row.payload, row.preference_key);
          return value === undefined ? [] : [[row.preference_key, value] as const];
        }),
      ),
    };
  }

  async putHost(host: Host): Promise<void> {
    await this.db.runAsync(
      'INSERT INTO cache_hosts (host_id, payload) VALUES (?, ?) ON CONFLICT(host_id) DO UPDATE SET payload = excluded.payload',
      [host.id, JSON.stringify(host)],
    );
  }

  async putWorkspace(workspace: Workspace): Promise<void> {
    await this.db.runAsync(
      'INSERT INTO cache_workspaces (workspace_id, host_id, payload) VALUES (?, ?, ?) ON CONFLICT(workspace_id) DO UPDATE SET host_id = excluded.host_id, payload = excluded.payload',
      [workspace.id, workspace.hostId, JSON.stringify(workspace)],
    );
  }

  async putProviders(hostId: string, providers: Provider[]): Promise<void> {
    await this.db.runAsync(
      'INSERT INTO cache_providers (host_id, payload) VALUES (?, ?) ON CONFLICT(host_id) DO UPDATE SET payload = excluded.payload',
      [hostId, JSON.stringify(providers)],
    );
  }

  async putConversation(conversation: Conversation): Promise<void> {
    await this.db.runAsync(
      'INSERT INTO cache_conversations (conversation_id, host_id, workspace_id, updated_at, payload) VALUES (?, ?, ?, ?, ?) ON CONFLICT(conversation_id) DO UPDATE SET host_id = excluded.host_id, workspace_id = excluded.workspace_id, updated_at = excluded.updated_at, payload = excluded.payload',
      [conversation.id, conversation.hostId, conversation.workspaceId, conversation.updatedAt, JSON.stringify(conversation)],
    );
  }

  async putTimeline(conversationId: string, items: TimelineItem[], cursor: CachedCursor): Promise<void> {
    await this.db.withExclusiveTransactionAsync(async (transaction) => {
      await transaction.runAsync('DELETE FROM cache_timeline_items WHERE conversation_id = ?', [conversationId]);
      for (const item of items) {
        await transaction.runAsync(
          'INSERT INTO cache_timeline_items (conversation_id, item_id, created_at, payload) VALUES (?, ?, ?, ?)',
          [conversationId, item.id, item.createdAt, JSON.stringify(item)],
        );
      }
      await transaction.runAsync(
        'INSERT INTO cache_cursors (conversation_id, epoch, min_seq, max_seq, has_older, has_newer) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(conversation_id) DO UPDATE SET epoch = excluded.epoch, min_seq = excluded.min_seq, max_seq = excluded.max_seq, has_older = excluded.has_older, has_newer = excluded.has_newer',
        [conversationId, cursor.epoch, cursor.minSeq, cursor.maxSeq, cursor.hasOlder ? 1 : 0, cursor.hasNewer ? 1 : 0],
      );
    });
  }

  async putPreference(key: string, value: unknown): Promise<void> {
    await this.db.runAsync(
      'INSERT INTO cache_preferences (preference_key, payload) VALUES (?, ?) ON CONFLICT(preference_key) DO UPDATE SET payload = excluded.payload',
      [key, JSON.stringify(value)],
    );
  }

  async removeHost(hostId: string): Promise<void> {
    await this.db.withExclusiveTransactionAsync(async (transaction) => {
      await transaction.runAsync('DELETE FROM cache_hosts WHERE host_id = ?', [hostId]);
      await transaction.runAsync('DELETE FROM cache_workspaces WHERE host_id = ?', [hostId]);
      await transaction.runAsync('DELETE FROM cache_providers WHERE host_id = ?', [hostId]);
      await transaction.runAsync('DELETE FROM cache_conversations WHERE host_id = ?', [hostId]);
    });
  }

  private async migrate(): Promise<void> {
    const row = await this.db.getFirstAsync<{ user_version: number }>('PRAGMA user_version');
    const current = row?.user_version ?? 0;
    if (current >= DATABASE_VERSION) return;
    if (current === 0) {
      await this.db.execAsync(`
        PRAGMA journal_mode = WAL;
        CREATE TABLE IF NOT EXISTS cache_hosts (
          host_id TEXT PRIMARY KEY NOT NULL,
          payload TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS cache_workspaces (
          workspace_id TEXT PRIMARY KEY NOT NULL,
          host_id TEXT NOT NULL,
          payload TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS cache_providers (
          host_id TEXT PRIMARY KEY NOT NULL,
          payload TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS cache_conversations (
          conversation_id TEXT PRIMARY KEY NOT NULL,
          host_id TEXT NOT NULL,
          workspace_id TEXT NOT NULL,
          updated_at INTEGER NOT NULL,
          payload TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS cache_timeline_items (
          conversation_id TEXT NOT NULL,
          item_id TEXT NOT NULL,
          created_at INTEGER NOT NULL,
          payload TEXT NOT NULL,
          PRIMARY KEY (conversation_id, item_id)
        );
        CREATE TABLE IF NOT EXISTS cache_cursors (
          conversation_id TEXT PRIMARY KEY NOT NULL,
          epoch TEXT NOT NULL,
          min_seq INTEGER NOT NULL,
          max_seq INTEGER NOT NULL,
          has_older INTEGER NOT NULL,
          has_newer INTEGER NOT NULL
        );
        CREATE TABLE IF NOT EXISTS cache_preferences (
          preference_key TEXT PRIMARY KEY NOT NULL,
          payload TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS cache_conversations_host_workspace_idx
          ON cache_conversations (host_id, workspace_id, updated_at DESC);
        PRAGMA user_version = 1;
      `);
    }
  }
}

function parseRows<T, V>(rows: T[], parse: (row: T) => V | undefined): V[] {
  return rows.flatMap((row) => {
    const value = parse(row);
    return value === undefined ? [] : [value];
  });
}

function parsePayload<T>(payload: string, key: string): T | undefined {
  try {
    return JSON.parse(payload) as T;
  } catch {
    // A damaged non-sensitive cache row should be ignored and refetched.
    return undefined;
  }
}
