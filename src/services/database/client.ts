import * as SQLite from 'expo-sqlite';

import { log } from '@/services/logger';

import { MIGRATIONS } from './schema';

const DATABASE_NAME = 'recall.db';

let databasePromise: Promise<SQLite.SQLiteDatabase> | null = null;

/**
 * Opens (once) and migrates the local database.
 *
 * Recall is local-first: this database is the source of truth and Supabase is
 * only ever a mirror of it.
 */
export function getDatabase(): Promise<SQLite.SQLiteDatabase> {
  if (!databasePromise) {
    databasePromise = openAndMigrate().catch((error) => {
      // Let the next caller retry rather than caching a rejected promise.
      databasePromise = null;
      throw error;
    });
  }
  return databasePromise;
}

async function openAndMigrate(): Promise<SQLite.SQLiteDatabase> {
  const db = await SQLite.openDatabaseAsync(DATABASE_NAME);

  await db.execAsync('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');

  const row = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version');
  const currentVersion = row?.user_version ?? 0;

  for (let version = currentVersion; version < MIGRATIONS.length; version++) {
    await db.execAsync(MIGRATIONS[version]);
    await db.execAsync(`PRAGMA user_version = ${version + 1}`);
    log.info('db', `migrated to schema version ${version + 1}`);
  }

  return db;
}

/** Used by "Reset Recall" in Settings. */
export async function resetDatabase(): Promise<void> {
  const db = await getDatabase();
  await db.execAsync('DELETE FROM screenshots; DELETE FROM jobs; DELETE FROM kv;');
  log.info('db', 'local database cleared');
}
