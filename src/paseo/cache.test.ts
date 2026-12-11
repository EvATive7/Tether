import { describe, expect, it } from 'vitest';

import { TetherCache, type SqliteConnection, type SqliteValue } from './cache';
import type { Conversation, Host, Provider, TimelineItem, Workspace } from '@/types';

class MemorySqlite implements SqliteConnection {
  readonly executed: string[] = [];
  readonly writes: { sql: string; params: readonly SqliteValue[] }[] = [];
  readonly tables = new Map<string, Map<string, Record<string, unknown>>>();
  version = 0;

  async execAsync(sql: string) {
    this.executed.push(sql);
    const match = /PRAGMA user_version = (\d+)/.exec(sql);
    this.version = match ? Number(match[1]) : this.version;
  }

  async runAsync(sql: string, params: readonly SqliteValue[] = []) {
    this.writes.push({ sql, params });
    if (sql.startsWith('INSERT INTO cache_hosts')) this.upsert('cache_hosts', String(params[0]), { host_id: params[0], payload: params[1] });
    if (sql.startsWith('INSERT INTO cache_workspaces')) this.upsert('cache_workspaces', String(params[0]), { workspace_id: params[0], host_id: params[1], payload: params[2] });
    if (sql.startsWith('INSERT INTO cache_providers')) this.upsert('cache_providers', String(params[0]), { host_id: params[0], payload: params[1] });
    if (sql.startsWith('INSERT INTO cache_conversations')) this.upsert('cache_conversations', String(params[0]), { conversation_id: params[0], host_id: params[1], workspace_id: params[2], updated_at: params[3], payload: params[4] });
    if (sql.startsWith('INSERT INTO cache_timeline_items')) this.upsert('cache_timeline_items', `${params[0]}:${params[1]}`, { conversation_id: params[0], item_id: params[1], created_at: params[2], payload: params[3] });
    if (sql.startsWith('INSERT INTO cache_cursors')) this.upsert('cache_cursors', String(params[0]), { conversation_id: params[0], epoch: params[1], minSeq: params[2], maxSeq: params[3], hasOlder: params[4], hasNewer: params[5] });
    if (sql.startsWith('INSERT INTO cache_preferences')) this.upsert('cache_preferences', String(params[0]), { preference_key: params[0], payload: params[1] });
    if (sql.startsWith('DELETE FROM cache_timeline_items WHERE conversation_id = ?')) this.deleteWhere('cache_timeline_items', 'conversation_id', params[0]);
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

  async getAllAsync<T>(sql: string): Promise<T[]> {
    const table = [...this.tables.keys()].find((name) => sql.includes(`FROM ${name}`));
    const values = table ? [...this.tables.get(table)!.values()] : [];
    if (sql.includes('ORDER BY conversation_id, created_at, item_id')) {
      values.sort((left, right) => Number(left.created_at) - Number(right.created_at));
    }
    return values as T[];
  }

  async getFirstAsync<T>(sql: string, params: readonly SqliteValue[] = []): Promise<T | null> {
    if (sql.includes('PRAGMA user_version')) return { user_version: this.version } as unknown as T;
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
    expect(db.version).toBe(2);
    expect(snapshot.hosts).toEqual([host]);
    expect(snapshot.workspaces).toEqual([workspace]);
    expect(snapshot.providersByHost[host.id]).toEqual([provider]);
    expect(snapshot.preferences.theme).toBe('dark');
  });

  it('hydrates timeline rows instead of duplicating them in conversation payloads', async () => {
    const db = new MemorySqlite();
    const cache = await TetherCache.open(db);
    await cache.putConversation({ ...conversation, items: [item('not-in-payload', 'ignored', 0)] });
    await cache.putTimelineChanges(conversation.id, [item('item-1', 'hello', 1)], cursor);

    const storedConversation = [...db.tables.get('cache_conversations')!.values()][0]!;
    expect(storedConversation.payload).not.toContain('not-in-payload');
    expect((await cache.hydrate()).conversations[0]?.items).toEqual([item('item-1', 'hello', 1)]);
  });

  it('upserts only changed timeline rows for deltas and replaces only explicit snapshots', async () => {
    const db = new MemorySqlite();
    const cache = await TetherCache.open(db);
    await cache.putTimelineSnapshot(conversation.id, [item('old', 'old', 1)], cursor);
    db.writes.length = 0;

    await cache.putTimelineChanges(conversation.id, [item('new', 'new', 2)], { ...cursor, maxSeq: 2 });
    expect(db.writes.some((write) => write.sql.startsWith('DELETE FROM cache_timeline_items'))).toBe(false);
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

  it('binds cache values instead of interpolating user content into SQL', async () => {
    const db = new MemorySqlite();
    const cache = await TetherCache.open(db);
    const hostile = { ...host, name: "x'); DROP TABLE cache_hosts; --" };
    await cache.putHost(hostile);

    const write = db.writes.find((entry) => entry.sql.startsWith('INSERT INTO cache_hosts'))!;
    expect(write.sql).not.toContain(hostile.name);
    expect(write.params).toContain(JSON.stringify(hostile));
  });
});
