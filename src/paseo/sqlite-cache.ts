import { openDatabaseAsync, type SQLiteDatabase } from 'expo-sqlite';

import { TetherCache, type SqliteConnection, type SqliteValue } from './cache';

const DATABASE_NAME = 'tether-cache.db';

function connection(database: SQLiteDatabase): SqliteConnection {
  return {
    execAsync: (sql) => database.execAsync(sql),
    runAsync: (sql, params = []) => database.runAsync(sql, [...params] as SqliteValue[]).then(() => undefined),
    getAllAsync: <T>(sql: string, params: readonly SqliteValue[] = []) => database.getAllAsync<T>(sql, [...params] as SqliteValue[]),
    getFirstAsync: <T>(sql: string, params: readonly SqliteValue[] = []) => database.getFirstAsync<T>(sql, [...params] as SqliteValue[]),
    withExclusiveTransactionAsync: async (task: (transaction: SqliteConnection) => Promise<void>) => {
      await database.withExclusiveTransactionAsync(async (transaction) => task(connection(transaction)));
    },
  };
}

export async function openTetherCache(): Promise<TetherCache> {
  return TetherCache.open(connection(await openDatabaseAsync(DATABASE_NAME)));
}
