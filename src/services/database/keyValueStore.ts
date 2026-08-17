import { getDatabase } from './client';

/** Small persisted scalars (settings, sync cursors) that do not deserve a table. */
export const keyValueStore = {
  async get<T>(key: string, fallback: T): Promise<T> {
    const db = await getDatabase();
    const row = await db.getFirstAsync<{ value: string }>('SELECT value FROM kv WHERE key = ?', [
      key,
    ]);
    if (!row) return fallback;
    try {
      return JSON.parse(row.value) as T;
    } catch {
      return fallback;
    }
  },

  async set(key: string, value: unknown): Promise<void> {
    const db = await getDatabase();
    await db.runAsync('INSERT OR REPLACE INTO kv (key, value) VALUES (?, ?)', [
      key,
      JSON.stringify(value),
    ]);
  },

  async remove(key: string): Promise<void> {
    const db = await getDatabase();
    await db.runAsync('DELETE FROM kv WHERE key = ?', [key]);
  },
};
