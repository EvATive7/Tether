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
  /** A successful empty network page has no covered sequence, even if its cursor is zero. */
  empty?: true;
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
type TimelineRow = { conversation_id: string; item_id: string; created_at: number; payload: string };
type CursorRow = CachedCursor & { conversation_id: string; hasOlder: number | boolean; hasNewer: number | boolean };
type PreferenceRow = { preference_key: string; payload: string };

/** Maximum recent timeline items per conversation. */
export const TIMELINE_ITEM_LIMIT = 300;
/** Maximum cached timelines by most recent access. */
export const TIMELINE_CONVERSATION_LIMIT = 30;

const DATABASE_VERSION = 6;

/** No-seq rows inherit a nearby sequence anchor so they stay in their turn and count toward trimming. */
const TIMELINE_ORDER = 'COALESCE(seq_anchor, seq_start, 0) DESC, sub_order DESC, created_at DESC, item_id DESC';

export class TetherCache {
  /**
   * `withExclusiveTransactionAsync` runs on its own connection, so two overlapping transactions (or a
   * plain write during one) hit SQLITE_BUSY as "database is locked". Every write goes through this queue.
   */
  private writeChain: Promise<unknown> = Promise.resolve();

  private constructor(private readonly db: SqliteConnection) {}

  static async open(connection: SqliteConnection): Promise<TetherCache> {
    const cache = new TetherCache(connection);
    await cache.migrate();
    return cache;
  }

  private write<T>(task: () => Promise<T>): Promise<T> {
    const run = this.writeChain.then(task, task);
    this.writeChain = run.then(() => undefined, () => undefined);
    return run;
  }

  /** Load metadata only on startup. readTimeline loads each conversation on demand. */
  async hydrate(): Promise<CacheSnapshot> {
    const [hosts, workspaces, providers, conversationRows, cursorRows, preferences] = await Promise.all([
      this.db.getAllAsync<HostRow>('SELECT host_id, payload FROM cache_hosts ORDER BY host_id'),
      this.db.getAllAsync<WorkspaceRow>('SELECT workspace_id, payload FROM cache_workspaces ORDER BY workspace_id'),
      this.db.getAllAsync<ProviderRow>('SELECT host_id, payload FROM cache_providers ORDER BY host_id'),
      this.db.getAllAsync<ConversationRow>('SELECT conversation_id, payload FROM cache_conversations ORDER BY updated_at DESC'),
      this.db.getAllAsync<CursorRow>('SELECT conversation_id, epoch, min_seq AS minSeq, max_seq AS maxSeq, has_older AS hasOlder, has_newer AS hasNewer FROM cache_cursors'),
      this.db.getAllAsync<PreferenceRow>('SELECT preference_key, payload FROM cache_preferences'),
    ]);
    const conversations = parseRows(conversationRows, (row) => {
      const stored = parsePayload<Conversation>(row.payload, row.conversation_id);
      return stored ? { ...stored, items: [] } : undefined;
    });

    return {
      hosts: parseRows(hosts, (row) => parsePayload<Host>(row.payload, row.host_id)),
      workspaces: parseRows(workspaces, (row) => parsePayload<Workspace>(row.payload, row.workspace_id)),
      providersByHost: Object.fromEntries(
        providers.flatMap((row) => {
          const value = parsePayload<Provider[]>(row.payload, row.host_id);
          return value ? [[row.host_id, value] as const] : [];
        }),
      ),
      conversations,
      cursors: Object.fromEntries(cursorRows.map((row) => [row.conversation_id, {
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

  /** Read the latest page in chronological order on open. */
  async readTimeline(conversationId: string, limit = TIMELINE_ITEM_LIMIT): Promise<TimelineItem[]> {
    const rows = await this.db.getAllAsync<TimelineRow>(
      `SELECT conversation_id, item_id, created_at, payload FROM cache_timeline_items WHERE conversation_id = ? ORDER BY ${TIMELINE_ORDER} LIMIT ?`,
      [conversationId, limit],
    );
    const items = rows
      .slice()
      .reverse()
      .flatMap((row) => {
        const item = parsePayload<TimelineItem>(row.payload, row.item_id);
        return item ? [item] : [];
      });
    return items;
  }

  /** Search cached user, assistant and reasoning text in the workspace. Return the latest hit per session. */
  async searchTimelineConversations(
    hostId: string,
    workspaceId: string,
    query: string,
    limit = 60,
  ): Promise<Record<string, string>> {
    const needle = query.trim();
    if (!needle) return {};
    const escaped = needle.replace(/[\\%_]/g, (ch) => `\\${ch}`);
    const rows = await this.db.getAllAsync<{ conversation_id: string; payload: string }>(
      `SELECT t.conversation_id, t.payload, MAX(t.created_at) AS matched_at
       FROM cache_timeline_items t
       INNER JOIN cache_conversations c ON c.conversation_id = t.conversation_id
       WHERE c.host_id = ? AND c.workspace_id = ?
         AND json_extract(t.payload, '$.kind') IN ('user', 'assistant', 'thinking')
         AND json_extract(t.payload, '$.text') LIKE ? ESCAPE '\\'
       GROUP BY t.conversation_id
       ORDER BY matched_at DESC
       LIMIT ?`,
      [hostId, workspaceId, `%${escaped}%`, limit],
    );
    const matches: Record<string, string> = {};
    for (const row of rows) {
      const item = parsePayload<TimelineItem>(row.payload, row.conversation_id);
      if (!item || (item.kind !== 'user' && item.kind !== 'assistant' && item.kind !== 'thinking')) continue;
      const snippet = extractSearchSnippet(item.text, needle);
      if (snippet) matches[row.conversation_id] = snippet;
    }
    return matches;
  }

  /** Record access for LRU eviction. */
  async touchTimeline(conversationId: string): Promise<void> {
    await this.write(() => this.db.runAsync(
      'INSERT INTO cache_timeline_usage (conversation_id, opened_at) VALUES (?, ?) ON CONFLICT(conversation_id) DO UPDATE SET opened_at = excluded.opened_at',
      [conversationId, Date.now()],
    ));
  }

  /** Keep timelines and cursors for the last TIMELINE_CONVERSATION_LIMIT opened conversations. */
  async evictTimelines(limit = TIMELINE_CONVERSATION_LIMIT): Promise<void> {
    await this.write(() => this.db.withExclusiveTransactionAsync(async (transaction) => {
      const keep = await transaction.getAllAsync<{ conversation_id: string }>(
        'SELECT conversation_id FROM cache_timeline_usage ORDER BY opened_at DESC LIMIT ?',
        [limit],
      );
      const keepIds = keep.map((row) => row.conversation_id);
      const placeholders = keepIds.map(() => '?').join(', ');
      const stale = await transaction.getAllAsync<{ conversation_id: string }>(
        keepIds.length
          ? `SELECT DISTINCT conversation_id FROM cache_timeline_items WHERE conversation_id NOT IN (${placeholders})`
          : 'SELECT DISTINCT conversation_id FROM cache_timeline_items',
        keepIds,
      );
      if (stale.length === 0) return;
      const ids = stale.map((row) => row.conversation_id);
      const marks = ids.map(() => '?').join(', ');
      await transaction.runAsync(`DELETE FROM cache_timeline_items WHERE conversation_id IN (${marks})`, ids);
      await transaction.runAsync(`DELETE FROM cache_cursors WHERE conversation_id IN (${marks})`, ids);
      await transaction.runAsync(`DELETE FROM cache_timeline_usage WHERE conversation_id IN (${marks})`, ids);
    }));
  }

  /** After a full listing, remove archived or deleted sessions with their timelines and cursors. */
  async pruneConversations(hostId: string, keepIds: string[]): Promise<void> {
    await this.write(() => this.db.withExclusiveTransactionAsync(async (transaction) => {
      const rows = await transaction.getAllAsync<{ conversation_id: string }>(
        'SELECT conversation_id FROM cache_conversations WHERE host_id = ?',
        [hostId],
      );
      const keep = new Set(keepIds);
      const stale = rows.map((row) => row.conversation_id).filter((id) => !keep.has(id));
      if (stale.length === 0) return;
      const marks = stale.map(() => '?').join(', ');
      await transaction.runAsync(`DELETE FROM cache_timeline_items WHERE conversation_id IN (${marks})`, stale);
      await transaction.runAsync(`DELETE FROM cache_cursors WHERE conversation_id IN (${marks})`, stale);
      await transaction.runAsync(`DELETE FROM cache_timeline_usage WHERE conversation_id IN (${marks})`, stale);
      await transaction.runAsync(`DELETE FROM cache_conversations WHERE conversation_id IN (${marks})`, stale);
    }));
  }

  async putHost(host: Host): Promise<void> {
    await this.write(() => this.db.runAsync(
      'INSERT INTO cache_hosts (host_id, payload) VALUES (?, ?) ON CONFLICT(host_id) DO UPDATE SET payload = excluded.payload',
      [host.id, JSON.stringify(host)],
    ));
  }

  async putWorkspace(workspace: Workspace): Promise<void> {
    await this.write(() => this.db.runAsync(
      'INSERT INTO cache_workspaces (workspace_id, host_id, payload) VALUES (?, ?, ?) ON CONFLICT(workspace_id) DO UPDATE SET host_id = excluded.host_id, payload = excluded.payload',
      [workspace.id, workspace.hostId, JSON.stringify(workspace)],
    ));
  }

  async putProviders(hostId: string, providers: Provider[]): Promise<void> {
    await this.write(() => this.db.runAsync(
      'INSERT INTO cache_providers (host_id, payload) VALUES (?, ?) ON CONFLICT(host_id) DO UPDATE SET payload = excluded.payload',
      [hostId, JSON.stringify(providers)],
    ));
  }

  async putConversation(conversation: Conversation): Promise<void> {
    const { items: _items, launch: _launch, ...metadata } = conversation;
    await this.write(() => this.db.runAsync(
      'INSERT INTO cache_conversations (conversation_id, host_id, workspace_id, updated_at, payload) VALUES (?, ?, ?, ?, ?) ON CONFLICT(conversation_id) DO UPDATE SET host_id = excluded.host_id, workspace_id = excluded.workspace_id, updated_at = excluded.updated_at, payload = excluded.payload',
      [conversation.id, conversation.hostId, conversation.workspaceId, conversation.updatedAt, JSON.stringify(metadata)],
    ));
  }

  async putDirectorySnapshot(host: Host, workspaces: Workspace[], providers: Provider[], conversations: Conversation[]): Promise<void> {
    await this.write(() => this.db.withExclusiveTransactionAsync(async (transaction) => {
      await batchUpsert(transaction, 'cache_hosts', ['host_id', 'payload'], [[host.id, JSON.stringify(host)]],
        'host_id', 'payload = excluded.payload');
      await batchUpsert(transaction, 'cache_providers', ['host_id', 'payload'], [[host.id, JSON.stringify(providers)]],
        'host_id', 'payload = excluded.payload');
      await batchUpsert(transaction, 'cache_workspaces', ['workspace_id', 'host_id', 'payload'], workspaces.map((workspace) => [
        workspace.id, workspace.hostId, JSON.stringify(workspace),
      ]), 'workspace_id', 'host_id = excluded.host_id, payload = excluded.payload');
      await batchUpsert(transaction, 'cache_conversations', ['conversation_id', 'host_id', 'workspace_id', 'updated_at', 'payload'], conversations.map((conversation) => {
        const { items: _items, launch: _launch, ...metadata } = conversation;
        return [conversation.id, conversation.hostId, conversation.workspaceId, conversation.updatedAt, JSON.stringify(metadata)];
      }), 'conversation_id', 'host_id = excluded.host_id, workspace_id = excluded.workspace_id, updated_at = excluded.updated_at, payload = excluded.payload');
    }));
  }

  /** The trimmed cursor belongs to disk only, never to the open timeline. */
  async putTimelineSnapshot(conversationId: string, items: TimelineItem[], cursor: CachedCursor): Promise<CachedCursor> {
    const kept = items.slice(-TIMELINE_ITEM_LIMIT);
    let effective = cursor;
    await this.write(() => this.db.withExclusiveTransactionAsync(async (transaction) => {
      await transaction.runAsync('DELETE FROM cache_timeline_items WHERE conversation_id = ?', [conversationId]);
      await insertTimelineItems(transaction, conversationId, kept, items);
      const retained = await trimTimelineItems(transaction, conversationId);
      effective = reconcileCursor(cursor, retained, kept.length < items.length);
      await upsertCursor(transaction, conversationId, effective);
    }));
    return effective;
  }

  /** Persist changed rows only; streamed deltas never rewrite the entire history. */
  async putTimelineChanges(
    conversationId: string,
    items: TimelineItem[],
    cursor: CachedCursor,
    resetEpoch = false,
    timeline?: readonly TimelineItem[],
  ): Promise<CachedCursor> {
    let effective = cursor;
    await this.write(() => this.db.withExclusiveTransactionAsync(async (transaction) => {
      const previous = await transaction.getFirstAsync<{ epoch: string }>(
        'SELECT epoch FROM cache_cursors WHERE conversation_id = ?',
        [conversationId],
      );
      if (resetEpoch && previous && previous.epoch !== cursor.epoch) {
        await transaction.runAsync('DELETE FROM cache_timeline_items WHERE conversation_id = ?', [conversationId]);
      }
      await insertTimelineItems(transaction, conversationId, items, timeline);
      const retained = await trimTimelineItems(transaction, conversationId);
      effective = reconcileCursor(cursor, retained, false);
      await upsertCursor(transaction, conversationId, effective);
    }));
    return effective;
  }

  /** Backwards-compatible helper for tests and explicit whole-page replacements. */
  async putTimeline(conversationId: string, items: TimelineItem[], cursor: CachedCursor): Promise<CachedCursor> {
    return this.putTimelineSnapshot(conversationId, items, cursor);
  }

  /** Drop an unreliable cursor to rebuild from the tail. */
  async deleteCursor(conversationId: string): Promise<void> {
    await this.write(() => this.db.runAsync('DELETE FROM cache_cursors WHERE conversation_id = ?', [conversationId]));
  }

  async putPreference(key: string, value: unknown): Promise<void> {
    await this.write(() => this.db.runAsync(
      'INSERT INTO cache_preferences (preference_key, payload) VALUES (?, ?) ON CONFLICT(preference_key) DO UPDATE SET payload = excluded.payload',
      [key, JSON.stringify(value)],
    ));
  }

  async removeConversation(conversationId: string): Promise<void> {
    await this.write(() => this.db.withExclusiveTransactionAsync(async (transaction) => {
      await transaction.runAsync('DELETE FROM cache_timeline_items WHERE conversation_id = ?', [conversationId]);
      await transaction.runAsync('DELETE FROM cache_cursors WHERE conversation_id = ?', [conversationId]);
      await transaction.runAsync('DELETE FROM cache_timeline_usage WHERE conversation_id = ?', [conversationId]);
      await transaction.runAsync('DELETE FROM cache_conversations WHERE conversation_id = ?', [conversationId]);
    }));
  }

  async removeWorkspace(workspaceId: string): Promise<void> {
    await this.write(() => this.db.runAsync('DELETE FROM cache_workspaces WHERE workspace_id = ?', [workspaceId]));
  }

  async removeHost(hostId: string): Promise<void> {
    await this.write(() => this.db.withExclusiveTransactionAsync(async (transaction) => {
      await transaction.runAsync('DELETE FROM cache_timeline_items WHERE conversation_id IN (SELECT conversation_id FROM cache_conversations WHERE host_id = ?)', [hostId]);
      await transaction.runAsync('DELETE FROM cache_cursors WHERE conversation_id IN (SELECT conversation_id FROM cache_conversations WHERE host_id = ?)', [hostId]);
      await transaction.runAsync('DELETE FROM cache_timeline_usage WHERE conversation_id IN (SELECT conversation_id FROM cache_conversations WHERE host_id = ?)', [hostId]);
      await transaction.runAsync('DELETE FROM cache_hosts WHERE host_id = ?', [hostId]);
      await transaction.runAsync('DELETE FROM cache_workspaces WHERE host_id = ?', [hostId]);
      await transaction.runAsync('DELETE FROM cache_providers WHERE host_id = ?', [hostId]);
      await transaction.runAsync('DELETE FROM cache_conversations WHERE host_id = ?', [hostId]);
      await transaction.runAsync('DELETE FROM cache_preferences WHERE preference_key IN (?, ?)', [`workspace:${hostId}`, `config:${hostId}`]);
    }));
  }

  private async migrate(): Promise<void> {
    const row = await this.db.getFirstAsync<{ user_version: number }>('PRAGMA user_version');
    const current = row?.user_version ?? 0;
    await this.migrateSchema(current);
    // WAL still allows a single writer: wait for a short while instead of failing immediately.
    await this.db.execAsync('PRAGMA busy_timeout = 5000');
  }

  private async migrateSchema(current: number): Promise<void> {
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
          seq_start INTEGER,
          seq_anchor INTEGER,
          sub_order INTEGER NOT NULL DEFAULT 0,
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
        CREATE TABLE IF NOT EXISTS cache_timeline_usage (
          conversation_id TEXT PRIMARY KEY NOT NULL,
          opened_at INTEGER NOT NULL
        );
        PRAGMA user_version = 6;
      `);
      return;
    }
    if (current === 1) {
      // Match v2. Leave seq_start to the v4 migration to avoid duplicate columns.
      await this.db.execAsync(`
        CREATE TABLE IF NOT EXISTS cache_timeline_items (
          conversation_id TEXT NOT NULL,
          item_id TEXT NOT NULL,
          created_at INTEGER NOT NULL,
          payload TEXT NOT NULL,
          PRIMARY KEY (conversation_id, item_id)
        );
        PRAGMA user_version = 2;
      `);
    }
    if (current <= 2) {
      // v3 tracks access for on-demand timeline reads. Backfill from updated_at.
      await this.db.execAsync(`
        CREATE TABLE IF NOT EXISTS cache_timeline_usage (
          conversation_id TEXT PRIMARY KEY NOT NULL,
          opened_at INTEGER NOT NULL
        );
        INSERT OR IGNORE INTO cache_timeline_usage (conversation_id, opened_at)
          SELECT conversation_id, updated_at FROM cache_conversations;
        PRAGMA user_version = 3;
      `);
    }
    if (current <= 3) {
      // v4 orders and trims by sequence. Backfill from payload.seqRange.start.
      // Ignore duplicate columns on upgrade paths that already include them, such as v1.
      await this.db.execAsync('ALTER TABLE cache_timeline_items ADD COLUMN seq_start INTEGER').catch(() => undefined);
      await this.db.withExclusiveTransactionAsync(async (transaction) => {
        const rows = await transaction.getAllAsync<{ conversation_id: string; item_id: string; payload: string }>(
          'SELECT conversation_id, item_id, payload FROM cache_timeline_items WHERE seq_start IS NULL',
        );
        for (const row of rows) {
          const item = parsePayload<TimelineItem>(row.payload, row.item_id);
          const start = item?.seqRange?.start;
          if (typeof start !== 'number') continue;
          await transaction.runAsync(
            'UPDATE cache_timeline_items SET seq_start = ? WHERE conversation_id = ? AND item_id = ?',
            [start, row.conversation_id, row.item_id],
          );
        }
      });
      await this.db.execAsync('PRAGMA user_version = 4');
    }
    // v5 lacks positional data for local rows. Invalidate only derived history and its cursors.
    await this.db.withExclusiveTransactionAsync(async (transaction) => {
      await transaction.execAsync(`
        DELETE FROM cache_timeline_items;
        DELETE FROM cache_cursors;
        ALTER TABLE cache_timeline_items ADD COLUMN seq_anchor INTEGER;
        ALTER TABLE cache_timeline_items ADD COLUMN sub_order INTEGER NOT NULL DEFAULT 0;
        PRAGMA user_version = 6;
      `);
    });
  }
}

async function batchUpsert(
  connection: SqliteConnection,
  table: string,
  columns: string[],
  rows: SqliteValue[][],
  conflictColumn: string,
  conflictUpdate: string,
): Promise<void> {
  const maxRows = 100;
  for (let offset = 0; offset < rows.length; offset += maxRows) {
    const chunk = rows.slice(offset, offset + maxRows);
    const values = chunk.map(() => `(${columns.map(() => '?').join(', ')})`).join(', ');
    await connection.runAsync(
      `INSERT INTO ${table} (${columns.join(', ')}) VALUES ${values} ON CONFLICT(${conflictColumn}) DO UPDATE SET ${conflictUpdate}`,
      chunk.flat(),
    );
  }
}

async function insertTimelineItems(
  connection: SqliteConnection,
  conversationId: string,
  items: TimelineItem[],
  timeline?: readonly TimelineItem[],
): Promise<void> {
  const changed = timeline ? new Set(items.map((item) => item.id)) : undefined;
  let anchor = -1;
  let order = 0;
  if (!timeline && items.length && !items[0]!.seqRange) {
    const last = await connection.getFirstAsync<{ seq_anchor: number; sub_order: number }>(
      `SELECT seq_anchor, sub_order FROM cache_timeline_items WHERE conversation_id = ? ORDER BY ${TIMELINE_ORDER} LIMIT 1`,
      [conversationId],
    );
    anchor = last?.seq_anchor ?? anchor;
    order = last?.sub_order ?? order;
  }
  for (const item of timeline ?? items) {
    const start = item.seqRange?.start;
    if (start !== undefined && start > anchor) {
      anchor = start;
      order = 0;
    } else order++;
    if (changed && !changed.has(item.id)) continue;
    await connection.runAsync(
      `INSERT INTO cache_timeline_items (conversation_id, item_id, created_at, seq_start, seq_anchor, sub_order, payload)
       VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT(conversation_id, item_id) DO UPDATE SET
       created_at = excluded.created_at, seq_start = excluded.seq_start, payload = excluded.payload,
       seq_anchor = CASE WHEN ? THEN seq_anchor ELSE excluded.seq_anchor END,
       sub_order = CASE WHEN ? THEN sub_order ELSE excluded.sub_order END`,
      [conversationId, item.id, item.createdAt, item.kind === 'turn_end' ? null : start ?? null, anchor, order, JSON.stringify(item),
        !timeline && start === undefined ? 1 : 0, !timeline && start === undefined ? 1 : 0],
    );
  }
}

/**
 * Keep the latest TIMELINE_ITEM_LIMIT rows by sequence and return the minimum retained sequence or null.
 * Advance cursor.minSeq accordingly so earlier pages never start at a deleted position.
 */
async function trimTimelineItems(connection: SqliteConnection, conversationId: string): Promise<number | null> {
  await connection.runAsync(
    `DELETE FROM cache_timeline_items WHERE conversation_id = ? AND item_id NOT IN (
       SELECT item_id FROM cache_timeline_items WHERE conversation_id = ? ORDER BY ${TIMELINE_ORDER} LIMIT ?
     )`,
    [conversationId, conversationId, TIMELINE_ITEM_LIMIT],
  );
  const row = await connection.getFirstAsync<{ min_seq: number | null }>(
    'SELECT MIN(seq_start) AS min_seq FROM cache_timeline_items WHERE conversation_id = ? AND seq_start IS NOT NULL',
    [conversationId],
  );
  return typeof row?.min_seq === 'number' ? row.min_seq : null;
}

/**
 * Keep minSeq at or above the earliest retained sequence.
 * Set hasOlder whenever advancing minSeq because earlier rows have left the cache.
 */
export function reconcileCursor(cursor: CachedCursor, retainedMinSeq: number | null, trimmed: boolean): CachedCursor {
  const minSeq = retainedMinSeq === null ? cursor.minSeq : Math.max(cursor.minSeq, retainedMinSeq);
  const hasOlder = cursor.hasOlder || trimmed || minSeq > cursor.minSeq;
  if (minSeq === cursor.minSeq && hasOlder === cursor.hasOlder) return cursor;
  return { ...cursor, minSeq, hasOlder };
}

async function upsertCursor(connection: SqliteConnection, conversationId: string, cursor: CachedCursor): Promise<void> {
  await connection.runAsync(
    'INSERT INTO cache_cursors (conversation_id, epoch, min_seq, max_seq, has_older, has_newer) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(conversation_id) DO UPDATE SET epoch = excluded.epoch, min_seq = excluded.min_seq, max_seq = excluded.max_seq, has_older = excluded.has_older, has_newer = excluded.has_newer',
    [conversationId, cursor.epoch, cursor.minSeq, cursor.maxSeq, cursor.hasOlder ? 1 : 0, cursor.hasNewer ? 1 : 0],
  );
}

function parseRows<T, V>(rows: T[], parse: (row: T) => V | undefined): V[] {
  return rows.flatMap((row) => {
    const value = parse(row);
    return value === undefined ? [] : [value];
  });
}

function parsePayload<T>(payload: string, _key: string): T | undefined {
  try {
    return JSON.parse(payload) as T;
  } catch {
    // A damaged non-sensitive cache row should be ignored and refetched.
    return undefined;
  }
}

/** Extract a compact one-line preview around the match. */
export function extractSearchSnippet(text: string, query: string, radiusChars = 24): string | null {
  const needle = query.trim().toLowerCase();
  if (!needle) return null;
  const idx = text.toLowerCase().indexOf(needle);
  if (idx < 0) return null;
  const start = Math.max(0, idx - radiusChars);
  const end = Math.min(text.length, idx + needle.length + radiusChars * 2);
  const slice = text.slice(start, end).replace(/\s+/g, ' ').trim();
  return `${start > 0 ? '…' : ''}${slice}${end < text.length ? '…' : ''}`;
}

export function searchItemsSnippet(items: readonly TimelineItem[], query: string): string | null {
  for (let i = items.length - 1; i >= 0; i -= 1) {
    const item = items[i]!;
    if (item.kind !== 'user' && item.kind !== 'assistant' && item.kind !== 'thinking') continue;
    const snippet = extractSearchSnippet(item.text, query);
    if (snippet) return snippet;
  }
  return null;
}
