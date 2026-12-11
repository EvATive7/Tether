import { describe, expect, it } from 'vitest';

import { TetherCache, type SqliteConnection, type SqliteValue } from './cache';
import type { Host, Provider, Workspace } from '@/types';

class MemorySqlite implements SqliteConnection {
  readonly executed: string[] = [];
  readonly writes: { sql: string; params: readonly SqliteValue[] }[] = [];
  readonly tables = new Map<string, Map<string, Record<string, unknown>>>();
  version = 0;

  async execAsync(sql: string) {
    this.executed.push(sql);
    this.version = 1;
  }

  async runAsync(sql: string, params: readonly SqliteValue[] = []) {
    this.writes.push({ sql, params });
    if (sql.startsWith('INSERT INTO cache_hosts')) this.upsert('cache_hosts', String(params[0]), { host_id: params[0], payload: params[1] });
    if (sql.startsWith('INSERT INTO cache_workspaces')) this.upsert('cache_workspaces', String(params[0]), { workspace_id: params[0], host_id: params[1], payload: params[2] });
    if (sql.startsWith('INSERT INTO cache_providers')) this.upsert('cache_providers', String(params[0]), { host_id: params[0], payload: params[1] });
    if (sql.startsWith('INSERT INTO cache_conversations')) this.upsert('cache_conversations', String(params[0]), { conversation_id: params[0], host_id: params[1], workspace_id: params[2], updated_at: params[3], payload: params[4] });
    if (sql.startsWith('INSERT INTO cache_preferences')) this.upsert('cache_preferences', String(params[0]), { preference_key: params[0], payload: params[1] });
  }

  async getAllAsync<T>(sql: string): Promise<T[]> {
    const table = [...this.tables.keys()].find((name) => sql.includes(`FROM ${name}`));
    return table ? ([...this.tables.get(table)!.values()] as T[]) : [];
  }

  async getFirstAsync<T>(sql: string): Promise<T | null> {
    return sql.includes('PRAGMA user_version') ? ({ user_version: this.version } as unknown as T) : null;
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
}

const host: Host = { id: 'host-1', name: '工作站', platform: 'windows', online: true, relay: 'relay.test' };
const workspace: Workspace = { id: 'workspace-1', hostId: host.id, name: 'My', path: 'C:\\My' };
const provider: Provider = { id: 'provider-1', name: 'Provider', models: [{ id: 'model-1', name: 'Model' }], thinking: [], modes: [] };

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
    expect(snapshot.hosts).toEqual([host]);
    expect(snapshot.workspaces).toEqual([workspace]);
    expect(snapshot.providersByHost[host.id]).toEqual([provider]);
    expect(snapshot.preferences.theme).toBe('dark');
  });

  it('binds cache values instead of interpolating user content into SQL', async () => {
    const db = new MemorySqlite();
    const cache = await TetherCache.open(db);
    const hostile = { ...host, name: "x'); DROP TABLE cache_hosts; --" };
    await cache.putHost(hostile);

    const write = db.writes.find((item) => item.sql.startsWith('INSERT INTO cache_hosts'))!;
    expect(write.sql).not.toContain(hostile.name);
    expect(write.params).toContain(JSON.stringify(hostile));
  });
});
