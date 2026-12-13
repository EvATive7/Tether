import { describe, expect, it } from 'vitest';

import { TetherCache, extractSearchSnippet, searchItemsSnippet, type SqliteConnection, type SqliteValue } from './cache';
import type { Conversation, Host, Provider, TimelineItem, Workspace } from '@/types';

class MemorySqlite implements SqliteConnection {
  readonly executed: string[] = [];
  readonly writes: { sql: string; params: readonly SqliteValue[] }[] = [];
  readonly reads: string[] = [];
  readonly tables = new Map<string, Map<string, Record<string, unknown>>>();
  version = 0;

  async execAsync(sql: string) {
    this.executed.push(sql);
    const match = /PRAGMA user_version = (\d+)/.exec(sql);
    this.version = match ? Number(match[1]) : this.version;
    for (const table of ['cache_timeline_items', 'cache_cursors', 'cache_timeline_usage']) {
      if (sql.includes(`DELETE FROM ${table};`)) this.tables.get(table)?.clear();
    }
    // Backfill existing conversations in v3 via INSERT OR IGNORE ... SELECT.
    if (sql.includes('INSERT OR IGNORE INTO cache_timeline_usage')) {
      for (const row of this.tables.get('cache_conversations')?.values() ?? []) {
        this.tables.get('cache_timeline_usage') ?? this.tables.set('cache_timeline_usage', new Map());
        const usage = this.tables.get('cache_timeline_usage')!;
        const id = String(row.conversation_id);
        if (!usage.has(id)) usage.set(id, { conversation_id: id, opened_at: row.updated_at });
      }
    }
  }

  async runAsync(sql: string, params: readonly SqliteValue[] = []) {
    this.writes.push({ sql, params });
    if (sql.startsWith('INSERT INTO cache_timeline_usage')) this.upsert('cache_timeline_usage', String(params[0]), { conversation_id: params[0], opened_at: params[1] });
    if (sql.startsWith('DELETE FROM cache_timeline_usage WHERE conversation_id = ?')) this.deleteWhere('cache_timeline_usage', 'conversation_id', params[0]);
    if (sql.startsWith('DELETE FROM cache_cursors WHERE conversation_id = ?')) this.deleteWhere('cache_cursors', 'conversation_id', params[0]);
    if (sql.startsWith('DELETE FROM cache_timeline_usage WHERE conversation_id IN (SELECT')) this.deleteForHost('cache_timeline_usage', params[0]);
    else if (sql.startsWith('DELETE FROM cache_timeline_usage WHERE conversation_id IN')) this.deleteMany('cache_timeline_usage', params);
    if (sql.startsWith('DELETE FROM cache_conversations WHERE conversation_id IN')) this.deleteMany('cache_conversations', params);
    for (const table of ['cache_timeline_items', 'cache_cursors']) {
      if (sql.startsWith(`DELETE FROM ${table} WHERE conversation_id IN (SELECT`)) this.deleteForHost(table, params[0]);
      else if (sql.startsWith(`DELETE FROM ${table} WHERE conversation_id IN`)) this.deleteMany(table, params);
    }
    if (sql.startsWith('INSERT INTO cache_hosts')) this.upsert('cache_hosts', String(params[0]), { host_id: params[0], payload: params[1] });
    if (sql.startsWith('INSERT INTO cache_workspaces')) this.upsert('cache_workspaces', String(params[0]), { workspace_id: params[0], host_id: params[1], payload: params[2] });
    if (sql.startsWith('INSERT INTO cache_providers')) this.upsert('cache_providers', String(params[0]), { host_id: params[0], payload: params[1] });
    if (sql.startsWith('INSERT INTO cache_conversations')) this.upsert('cache_conversations', String(params[0]), { conversation_id: params[0], host_id: params[1], workspace_id: params[2], updated_at: params[3], payload: params[4] });
    if (sql.startsWith('INSERT INTO cache_timeline_items')) this.upsert('cache_timeline_items', `${params[0]}:${params[1]}`, { conversation_id: params[0], item_id: params[1], created_at: params[2], seq_start: params[3], seq_anchor: params[4], sub_order: params[5], payload: params[6] });
    if (sql.startsWith('UPDATE cache_timeline_items SET seq_start')) {
      const row = this.tables.get('cache_timeline_items')?.get(`${params[1]}:${params[2]}`);
      if (row) row.seq_start = params[0];
    }
    if (sql.startsWith('INSERT INTO cache_cursors')) this.upsert('cache_cursors', String(params[0]), { conversation_id: params[0], epoch: params[1], minSeq: params[2], maxSeq: params[3], hasOlder: params[4], hasNewer: params[5] });
    if (sql.startsWith('INSERT INTO cache_preferences')) this.upsert('cache_preferences', String(params[0]), { preference_key: params[0], payload: params[1] });
    if (sql.startsWith('DELETE FROM cache_timeline_items WHERE conversation_id = ?') && sql.includes('item_id NOT IN')) {
      this.trimTimeline(String(params[0]), Number(params[2]));
    } else if (sql.startsWith('DELETE FROM cache_timeline_items WHERE conversation_id = ?')) {
      this.deleteWhere('cache_timeline_items', 'conversation_id', params[0]);
    }
    if (sql.startsWith('DELETE FROM cache_timeline_items WHERE conversation_id IN')) this.deleteForHost('cache_timeline_items', params[0]);
    if (sql.startsWith('DELETE FROM cache_cursors WHERE conversation_id IN')) this.deleteForHost('cache_cursors', params[0]);
    if (sql.startsWith('DELETE FROM cache_preferences WHERE preference_key IN')) {
      this.deleteWhere('cache_preferences', 'preference_key', params[0]);
      this.deleteWhere('cache_preferences', 'preference_key', params[1]);
    }
    if (sql.startsWith('DELETE FROM cache_') && sql.endsWith('WHERE host_id = ?')) {
      const table = /DELETE FROM (cache_\w+)/.exec(sql)?.[1];
      if (table) this.deleteWhere(table, 'host_id', params[0]);
    }
  }

  async getAllAsync<T>(sql: string, params: readonly SqliteValue[] = []): Promise<T[]> {
    this.reads.push(sql);
    if (sql.includes('SELECT MIN(seq_start)')) {
      const mine = [...(this.tables.get('cache_timeline_items')?.values() ?? [])]
        .filter((row) => row.conversation_id === params[0] && typeof row.seq_start === 'number');
      return [{ min_seq: mine.length ? Math.min(...mine.map((row) => Number(row.seq_start))) : null }] as T[];
    }
    if (sql.includes('WHERE seq_start IS NULL')) {
      return [...(this.tables.get('cache_timeline_items')?.values() ?? [])]
        .filter((row) => row.seq_start === undefined || row.seq_start === null) as T[];
    }
    if (sql.includes('SELECT DISTINCT conversation_id FROM cache_timeline_items')) {
      const keep = new Set(params.map(String));
      const ids = new Set([...(this.tables.get('cache_timeline_items')?.values() ?? [])]
        .map((row) => String(row.conversation_id))
        .filter((id) => !keep.has(id)));
      return [...ids].map((conversation_id) => ({ conversation_id })) as T[];
    }
    const table = [...this.tables.keys()].find((name) => sql.includes(`FROM ${name}`));
    let values = table ? [...this.tables.get(table)!.values()] : [];
    if (table === 'cache_conversations' && sql.includes('WHERE host_id = ?')) {
      values = values.filter((row) => row.host_id === params[0]);
    }
    if (sql.includes('ORDER BY opened_at DESC')) {
      values.sort((left, right) => Number(right.opened_at) - Number(left.opened_at));
      const limit = Number(params[0]);
      if (Number.isFinite(limit)) values = values.slice(0, limit);
    }
    if (sql.includes('ORDER BY COALESCE(seq_anchor')) {
      values = values.filter((row) => row.conversation_id === params[0]);
      values.sort((left, right) => Number(right.seq_anchor) - Number(left.seq_anchor)
        || Number(right.sub_order) - Number(left.sub_order)
        || Number(right.created_at) - Number(left.created_at));
      values = values.slice(0, Number(params[1]));
    }
    if (sql.includes('ORDER BY created_at DESC') && !sql.includes('COALESCE(seq_anchor')) {
      values.sort((left, right) => Number(right.created_at) - Number(left.created_at) || String(right.item_id).localeCompare(String(left.item_id)));
      const limit = Number(params[params.length - 1]);
      if (Number.isFinite(limit)) values = values.slice(0, limit);
    }
    if (sql.includes('ORDER BY conversation_id, created_at, item_id')) {
      values.sort((left, right) => Number(left.created_at) - Number(right.created_at));
    }
    return values as T[];
  }

  async getFirstAsync<T>(sql: string, params: readonly SqliteValue[] = []): Promise<T | null> {
    if (sql.includes('PRAGMA user_version')) return { user_version: this.version } as unknown as T;
    if (sql.includes('SELECT MIN(seq_start)')) {
      const mine = [...(this.tables.get('cache_timeline_items')?.values() ?? [])]
        .filter((row) => row.conversation_id === params[0] && typeof row.seq_start === 'number');
      return { min_seq: mine.length ? Math.min(...mine.map((row) => Number(row.seq_start))) : null } as unknown as T;
    }
    if (sql.includes('FROM cache_cursors')) return (this.tables.get('cache_cursors')?.get(String(params[0])) as T | undefined) ?? null;
    return null;
  }

  withExclusiveTransactionAsync(task: (connection: SqliteConnection) => Promise<void>): Promise<void> {
    return task(this);
  }

  private upsert(table: string, key: string, row: Record<string, unknown>) {
    let rows = this.tables.get(table);
    if (!rows) {
      rows = new Map();
      this.tables.set(table, rows);
    }
    rows.set(key, row);
  }

  /** Keep only the latest entries per conversation, matching trimTimelineItems. */
  private trimTimeline(conversationId: string, limit: number) {
    const rows = this.tables.get('cache_timeline_items');
    if (!rows) return;
    const mine = [...rows.entries()]
      .filter(([, row]) => row.conversation_id === conversationId)
      .sort(([leftKey, left], [rightKey, right]) =>
        Number(right.seq_anchor) - Number(left.seq_anchor)
        || Number(right.sub_order) - Number(left.sub_order)
        || Number(right.created_at) - Number(left.created_at)
        || String(rightKey).localeCompare(String(leftKey)));
    for (const [key] of mine.slice(limit)) rows.delete(key);
  }

  private deleteMany(table: string, params: readonly SqliteValue[]) {
    const rows = this.tables.get(table);
    if (!rows) return;
    const ids = new Set(params.map(String));
    for (const [key, row] of rows) {
      if (ids.has(String(row.conversation_id ?? key))) rows.delete(key);
    }
  }

  private deleteWhere(table: string, column: string, value: SqliteValue) {
    const rows = this.tables.get(table);
    if (!rows) return;
    for (const [key, row] of rows) if (row[column] === value) rows.delete(key);
  }

  private deleteForHost(table: string, hostId: SqliteValue) {
    const conversationIds = new Set(
      [...(this.tables.get('cache_conversations')?.values() ?? [])]
        .filter((row) => row.host_id === hostId)
        .map((row) => row.conversation_id),
    );
    const rows = this.tables.get(table);
    if (!rows) return;
    for (const [key, row] of rows) if (conversationIds.has(row.conversation_id)) rows.delete(key);
  }
}

const host: Host = { id: 'host-1', name: '工作站', platform: 'windows', online: true, relay: 'relay.test' };
const workspace: Workspace = { id: 'workspace-1', hostId: host.id, name: 'My', path: 'C:\\My' };
const provider: Provider = { id: 'provider-1', name: 'Provider', models: [{ id: 'model-1', name: 'Model' }], thinking: [], modes: [] };
const conversation: Conversation = {
  id: 'conversation-1',
  hostId: host.id,
  workspaceId: workspace.id,
  title: '对话',
  config: { provider: provider.id, modelId: 'model-1', thinkingId: '', modeId: '' },
  updatedAt: 1,
  status: 'idle',
  items: [],
};
const cursor = { epoch: 'epoch-1', minSeq: 1, maxSeq: 1, hasOlder: false, hasNewer: false };
const item = (id: string, text: string, createdAt: number): TimelineItem => ({ kind: 'assistant', id, text, createdAt });

describe('TetherCache', () => {
  it('migrates with WAL and hydrates non-sensitive records', async () => {
    const db = new MemorySqlite();
    const cache = await TetherCache.open(db);
    await cache.putHost(host);
    await cache.putWorkspace(workspace);
    await cache.putProviders(host.id, [provider]);
    await cache.putPreference('theme', 'dark');

    const snapshot = await cache.hydrate();

    expect(db.executed[0]).toContain('PRAGMA journal_mode = WAL');
    expect(db.version).toBe(6);
    expect(db.executed.some((sql) => sql.includes('cache_timeline_usage'))).toBe(true);
    expect(snapshot.hosts).toEqual([host]);
    expect(snapshot.workspaces).toEqual([workspace]);
    expect(snapshot.providersByHost[host.id]).toEqual([provider]);
    expect(snapshot.preferences.theme).toBe('dark');
  });

  it('omits creation-only profile fields from both conversation cache paths', async () => {
    const db = new MemorySqlite();
    const cache = await TetherCache.open(db);
    const draft = { ...conversation, launch: { options: { fast: true }, systemPrompt: 'Review changes' } };
    await cache.putConversation(draft);
    expect((await cache.hydrate()).conversations[0]).not.toHaveProperty('launch');
    await cache.putDirectorySnapshot(host, [workspace], [provider], [draft]);
    expect((await cache.hydrate()).conversations[0]).not.toHaveProperty('launch');
  });

  it('hydrates conversation metadata only and reads timeline on demand', async () => {
    const db = new MemorySqlite();
    const cache = await TetherCache.open(db);
    await cache.putConversation({ ...conversation, items: [item('not-in-payload', 'ignored', 0)] });
    await cache.putTimelineChanges(conversation.id, [item('item-1', 'hello', 1)], cursor);

    const storedConversation = [...db.tables.get('cache_conversations')!.values()][0]!;
    expect(storedConversation.payload).not.toContain('not-in-payload');

    db.reads.length = 0;
    const snapshot = await cache.hydrate();
    expect(snapshot.conversations[0]?.items).toEqual([]);
    expect(db.reads.some((sql) => sql.includes('cache_timeline_items'))).toBe(false);

    expect(await cache.readTimeline(conversation.id)).toEqual([item('item-1', 'hello', 1)]);
  });

  it('upgrades v5 without keeping unanchored history or dangling cursors', async () => {
    const db = new MemorySqlite();
    db.version = 5;
    db.tables.set('cache_cursors', new Map([['c', { conversation_id: 'c' }]]));
    db.tables.set('cache_timeline_items', new Map([['c:x', { conversation_id: 'c' }]]));
    const cache = await TetherCache.open(db);
    expect(db.version).toBe(6);
    expect(db.executed.join(' ')).toContain('ADD COLUMN seq_anchor');
    expect((await cache.hydrate()).cursors).toEqual({});
    expect(await cache.readTimeline('c')).toEqual([]);
  });

  it('trims local rows with their turns and restores exact order across sparse updates', async () => {
    const db = new MemorySqlite();
    const cache = await TetherCache.open(db);
    const rows: TimelineItem[] = [];
    for (let seq = 1; seq <= 65; seq++) {
      rows.push(
        { ...item('a' + seq, 'text', 100), seqRange: { epoch: 'epoch-1', start: seq, end: seq } },
        { kind: 'permission', id: 'p' + seq, status: 'allowed', detail: '', tool: 'shell', title: { text: 'tool' }, createdAt: 90 },
        { kind: 'turn_end', id: 'end' + seq, status: 'failed', createdAt: 80 },
        { kind: 'assistant', id: 'err' + seq, text: 'error', error: true, createdAt: 70 },
        { kind: 'user', id: 'local' + seq, text: 'failed', sendStatus: 'failed', createdAt: 60 },
      );
    }
    await cache.putTimelineSnapshot('c', rows.slice(0, 295), cursor);
    await cache.putTimelineChanges('c', rows.slice(295), cursor, false, rows);
    await cache.putTimelineChanges('c', [rows[51]!], cursor, false, rows);
    const reopened = await TetherCache.open(db);
    expect(await reopened.readTimeline('c')).toEqual(rows.slice(-300));
  });

  it('keeps only the newest timeline items per conversation', async () => {
    const db = new MemorySqlite();
    const cache = await TetherCache.open(db);
    const many = Array.from({ length: 320 }, (_, index) => item(`item-${index}`, `text ${index}`, index));
    await cache.putTimelineSnapshot(conversation.id, many, { ...cursor, minSeq: 0, maxSeq: 319 });

    const stored = [...db.tables.get('cache_timeline_items')!.values()];
    expect(stored).toHaveLength(300);
    const read = await cache.readTimeline(conversation.id, 5);
    expect(read.map((entry) => entry.id)).toEqual(['item-315', 'item-316', 'item-317', 'item-318', 'item-319']);
  });

  it('raises the cursor minSeq to the earliest retained row after trimming', async () => {
    const db = new MemorySqlite();
    const cache = await TetherCache.open(db);
    const many = Array.from({ length: 320 }, (_, index) => ({
      ...item(`item-${index}`, `text ${index}`, index),
      seqRange: { epoch: 'epoch-1', start: index, end: index },
    }));

    const effective = await cache.putTimelineSnapshot(conversation.id, many, {
      epoch: 'epoch-1', minSeq: 0, maxSeq: 319, hasOlder: false, hasNewer: false,
    });

    expect(effective).toMatchObject({ minSeq: 20, hasOlder: true });
    expect(db.tables.get('cache_cursors')?.get(conversation.id)).toMatchObject({ minSeq: 20, hasOlder: 1 });
    const read = await cache.readTimeline(conversation.id, 3);
    expect(read.map((entry) => entry.id)).toEqual(['item-317', 'item-318', 'item-319']);
  });

  it('leaves the cursor as-is when nothing was trimmed', async () => {
    const db = new MemorySqlite();
    const cache = await TetherCache.open(db);
    const items = Array.from({ length: 5 }, (_, index) => ({
      ...item(`item-${index}`, `text ${index}`, index),
      seqRange: { epoch: 'epoch-1', start: index, end: index },
    }));
    const cursor = { epoch: 'epoch-1', minSeq: 0, maxSeq: 4, hasOlder: true, hasNewer: false };
    expect(await cache.putTimelineSnapshot(conversation.id, items, cursor)).toBe(cursor);
    expect(await cache.putTimelineChanges(conversation.id, [items[0]!], cursor)).toMatchObject({ minSeq: 0, hasOlder: true });
  });

  it('evicts timelines of conversations that were not opened recently', async () => {
    const db = new MemorySqlite();
    const cache = await TetherCache.open(db);
    for (const [index, id] of ['c-old', 'c-mid', 'c-new'].entries()) {
      await cache.putTimelineChanges(id, [item(`${id}-1`, id, index)], cursor);
      await cache.touchTimeline(id);
      await new Promise((resolve) => setTimeout(resolve, 2));
    }

    await cache.evictTimelines(2);

    expect([...db.tables.get('cache_timeline_items')!.values()].map((row) => row.conversation_id))
      .toEqual(['c-mid', 'c-new']);
    expect([...db.tables.get('cache_cursors')!.values()].map((row) => row.conversation_id)).toEqual(['c-mid', 'c-new']);
    expect(db.tables.get('cache_timeline_usage')?.has('c-old')).toBe(false);
  });

  it('prunes conversations the daemon no longer lists', async () => {
    const db = new MemorySqlite();
    const cache = await TetherCache.open(db);
    const other: Conversation = { ...conversation, id: 'conversation-2' };
    await cache.putConversation(conversation);
    await cache.putConversation(other);
    await cache.putTimelineChanges(conversation.id, [item('a', 'a', 1)], cursor);
    await cache.putTimelineChanges(other.id, [item('b', 'b', 2)], cursor);
    await cache.touchTimeline(other.id);

    await cache.pruneConversations(host.id, [conversation.id]);

    expect((await cache.hydrate()).conversations.map((entry) => entry.id)).toEqual([conversation.id]);
    expect([...db.tables.get('cache_timeline_items')!.values()].map((row) => row.conversation_id)).toEqual([conversation.id]);
    expect(db.tables.get('cache_cursors')?.has(other.id)).toBe(false);
    expect(db.tables.get('cache_timeline_usage')?.has(other.id)).toBe(false);
  });

  it('upgrades a v2 cache, backfills timeline usage and drops pre-v5 timeline rows', async () => {
    const db = new MemorySqlite();
    db.version = 2;
    db.tables.set('cache_conversations', new Map([['conversation-1', {
      conversation_id: conversation.id,
      host_id: host.id,
      workspace_id: workspace.id,
      updated_at: 4242,
      payload: JSON.stringify(conversation),
    }]]));
    db.tables.set('cache_timeline_items', new Map([['conversation-1:item-1', {
      conversation_id: conversation.id,
      item_id: 'item-1',
      created_at: 1,
      payload: JSON.stringify(item('item-1', 'kept', 1)),
    }]]));

    const cache = await TetherCache.open(db);

    expect(db.version).toBe(6);
    expect(db.executed.some((sql) => sql.includes('cache_timeline_usage'))).toBe(true);
    expect(db.executed.some((sql) => sql.includes('ADD COLUMN seq_start'))).toBe(true);
    expect(db.tables.get('cache_timeline_usage')?.get(conversation.id)).toMatchObject({ opened_at: 4242 });
    expect((await cache.hydrate()).conversations[0]?.items).toEqual([]);
    // v5 clears previously translated timeline rows for a fresh daemon fetch on next open.
    expect(db.tables.get('cache_timeline_items')).toHaveLength(0);
    expect(await cache.readTimeline(conversation.id)).toEqual([]);
  });

  it('clears cached timeline rows and cursors when upgrading a v4 cache to v5', async () => {
    const db = new MemorySqlite();
    db.version = 4;
    db.tables.set('cache_conversations', new Map([['conversation-1', {
      conversation_id: conversation.id,
      host_id: host.id,
      workspace_id: workspace.id,
      updated_at: 9,
      payload: JSON.stringify(conversation),
    }]]));
    db.tables.set('cache_timeline_items', new Map([['conversation-1:item-1', {
      conversation_id: conversation.id,
      item_id: 'item-1',
      created_at: 1,
      seq_start: 1,
      payload: JSON.stringify({ ...item('item-1', '运行 pwd', 1), kind: 'tool', title: '运行 pwd' }),
    }]]));
    db.tables.set('cache_cursors', new Map([['conversation-1', {
      conversation_id: conversation.id,
      epoch: 'epoch-1',
      minSeq: 1,
      maxSeq: 1,
      hasOlder: 0,
      hasNewer: 0,
    }]]));
    db.tables.set('cache_preferences', new Map([['settings:theme', { preference_key: 'settings:theme', payload: '"dark"' }]]));

    const cache = await TetherCache.open(db);
    const snapshot = await cache.hydrate();

    expect(db.version).toBe(6);
    expect(db.tables.get('cache_timeline_items')).toHaveLength(0);
    expect(db.tables.get('cache_cursors')).toHaveLength(0);
    // Preserve metadata and preferences. Only timeline rows may contain stale translations.
    expect(snapshot.conversations.map((entry) => entry.id)).toEqual([conversation.id]);
    expect(snapshot.preferences).toEqual({ 'settings:theme': 'dark' });
    expect(await cache.readTimeline(conversation.id)).toEqual([]);
  });

  it('upserts only changed timeline rows for deltas and replaces only explicit snapshots', async () => {
    const db = new MemorySqlite();
    const cache = await TetherCache.open(db);
    await cache.putTimelineSnapshot(conversation.id, [item('old', 'old', 1)], cursor);
    db.writes.length = 0;

    await cache.putTimelineChanges(conversation.id, [item('new', 'new', 2)], { ...cursor, maxSeq: 2 });
    // Allow only per-conversation trimming, never wholesale rewrites.
    expect(db.writes.some((write) => write.sql.startsWith('DELETE FROM cache_timeline_items') && !write.sql.includes('item_id NOT IN'))).toBe(false);
    expect(db.tables.get('cache_timeline_items')).toHaveLength(2);

    await cache.putTimelineSnapshot(conversation.id, [item('fresh', 'fresh', 3)], { ...cursor, minSeq: 3, maxSeq: 3 });
    expect([...db.tables.get('cache_timeline_items')!.values()].map((row) => row.item_id)).toEqual(['fresh']);
  });

  it('removes timeline rows and cursors before deleting a host directory', async () => {
    const db = new MemorySqlite();
    const cache = await TetherCache.open(db);
    await cache.putHost(host);
    await cache.putConversation(conversation);
    await cache.putTimelineChanges(conversation.id, [item('item-1', 'hello', 1)], cursor);
    await cache.putPreference(`workspace:${host.id}`, workspace.id);
    await cache.putPreference(`config:${host.id}`, { provider: provider.id });
    await cache.putPreference('settings:theme', 'dark');

    await cache.removeHost(host.id);

    expect(db.tables.get('cache_timeline_items')).toHaveLength(0);
    expect(db.tables.get('cache_cursors')).toHaveLength(0);
    expect((await cache.hydrate()).preferences).toEqual({ 'settings:theme': 'dark' });
    const deleteSql = db.writes.filter((write) => write.sql.startsWith('DELETE')).map((write) => write.sql);
    expect(deleteSql.indexOf('DELETE FROM cache_timeline_items WHERE conversation_id IN (SELECT conversation_id FROM cache_conversations WHERE host_id = ?)'))
      .toBeLessThan(deleteSql.indexOf('DELETE FROM cache_conversations WHERE host_id = ?'));
  });

  it('upgrades a v1 cache through v5, backfilling seq_start without adding the column twice', async () => {
    const db = new MemorySqlite();
    db.version = 1;
    db.tables.set('cache_conversations', new Map([['conversation-1', {
      conversation_id: conversation.id,
      host_id: host.id,
      workspace_id: workspace.id,
      updated_at: 7,
      payload: JSON.stringify(conversation),
    }]]));
    db.tables.set('cache_timeline_items', new Map([
      ['conversation-1:item-1', {
        conversation_id: conversation.id,
        item_id: 'item-1',
        created_at: 1,
        payload: JSON.stringify({ ...item('item-1', 'ranged', 1), seqRange: { epoch: 'epoch-1', start: 5, end: 6 } }),
      }],
      ['conversation-1:local-1', {
        conversation_id: conversation.id,
        item_id: 'local-1',
        created_at: 2,
        payload: JSON.stringify(item('local-1', 'no seq', 2)),
      }],
    ]));

    await TetherCache.open(db);

    expect(db.version).toBe(6);
    expect(db.executed.filter((sql) => sql.includes('ADD COLUMN seq_start'))).toHaveLength(1);
    // Check recorded writes since v5 clears rows after the v4 seq_start backfill.
    expect(db.writes.some((write) => write.sql.startsWith('UPDATE cache_timeline_items SET seq_start'))).toBe(true);
    expect(db.tables.get('cache_timeline_items')).toHaveLength(0);
  });

  it('binds cache values instead of interpolating user content into SQL', async () => {
    const db = new MemorySqlite();
    const cache = await TetherCache.open(db);
    const hostile = { ...host, name: "x'); DROP TABLE cache_hosts; --" };
    await cache.putHost(hostile);

    const write = db.writes.find((entry) => entry.sql.startsWith('INSERT INTO cache_hosts'))!;
    expect(write.sql).not.toContain(hostile.name);
    expect(write.params).toContain(JSON.stringify(hostile));
  });

  it('serializes writes so exclusive transactions never overlap', async () => {
    // withExclusiveTransactionAsync runs on its own connection; overlapping ones fail with SQLITE_BUSY.
    class SlowSqlite extends MemorySqlite {
      active = 0;
      maxActive = 0;
      override async withExclusiveTransactionAsync(task: (connection: SqliteConnection) => Promise<void>) {
        this.active += 1;
        this.maxActive = Math.max(this.maxActive, this.active);
        await new Promise((resolve) => setTimeout(resolve, 2));
        try {
          await task(this);
        } finally {
          this.active -= 1;
        }
      }
    }
    const db = new SlowSqlite();
    const cache = await TetherCache.open(db);

    await Promise.all([
      cache.putTimelineSnapshot('conversation-1', [item('a', 'x', 1)], cursor),
      cache.putTimelineSnapshot('conversation-2', [item('b', 'y', 2)], cursor),
      cache.putTimelineChanges('conversation-3', [item('c', 'z', 3)], cursor),
      cache.putDirectorySnapshot(host, [workspace], [provider], [conversation]),
      cache.removeConversation('conversation-4'),
    ]);

    expect(db.maxActive).toBe(1);
    expect(db.tables.get('cache_conversations')?.has('conversation-1')).toBe(true);
  });

  it('extracts concise search snippets from matching timeline messages', () => {
    expect(extractSearchSnippet('Please configure the Redis cache TTL to 60 seconds.', 'redis')).toContain('Redis cache TTL');
    expect(searchItemsSnippet([
      { kind: 'tool', id: 't1', createdAt: 1, tool: 'shell', title: { text: 'redis-cli' }, status: 'done' },
      item('a1', 'Connected to Redis cluster cleanly', 2),
    ], 'redis')).toBe('Connected to Redis cluster cleanly');
    expect(searchItemsSnippet([
      { kind: 'tool', id: 't1', createdAt: 1, tool: 'shell', title: { text: 'redis-cli' }, status: 'done' },
    ], 'redis')).toBeNull();
  });
});
