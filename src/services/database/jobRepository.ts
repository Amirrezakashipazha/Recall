import type { ScreenshotJob, ScreenshotJobStatus } from '@/types';

import { getDatabase } from './client';

export interface NewJobInput {
  id: string;
  assetId: string;
  uri: string;
  localUri?: string | null;
  createdAt: number;
}

export interface JobPatch {
  status?: ScreenshotJobStatus;
  retries?: number;
  lastError?: string | null;
  nextAttemptAt?: number;
  localUri?: string | null;
}

interface JobRow {
  id: string;
  asset_id: string;
  uri: string;
  local_uri: string | null;
  created_at: number;
  status: string;
  retries: number;
  last_error: string | null;
  next_attempt_at: number;
  updated_at: number;
}

function mapRow(row: JobRow): ScreenshotJob {
  return {
    id: row.id,
    assetId: row.asset_id,
    uri: row.uri,
    localUri: row.local_uri,
    createdAt: row.created_at,
    status: row.status as ScreenshotJobStatus,
    retries: row.retries,
    lastError: row.last_error,
    nextAttemptAt: row.next_attempt_at,
  };
}

/**
 * The queue is persisted rather than held in memory so a screenshot survives
 * the app being killed, a crash, or the device going offline mid-analysis.
 */
export interface JobRepository {
  enqueue(input: NewJobInput): Promise<{ job: ScreenshotJob; created: boolean }>;
  claimNext(now: number): Promise<ScreenshotJob | null>;
  update(id: string, patch: JobPatch): Promise<void>;
  findByAssetId(assetId: string): Promise<ScreenshotJob | null>;
  countByStatus(): Promise<Record<ScreenshotJobStatus, number>>;
  /** Jobs left in `processing` by a killed process are safe to retry. */
  requeueStale(olderThan: number): Promise<number>;
  purgeCompleted(before: number): Promise<void>;
  listFailed(limit: number): Promise<ScreenshotJob[]>;
  removeByAssetId(assetId: string): Promise<void>;
  removeFailed(): Promise<void>;
}

class SqliteJobRepository implements JobRepository {
  async enqueue(input: NewJobInput): Promise<{ job: ScreenshotJob; created: boolean }> {
    const existing = await this.findByAssetId(input.assetId);
    if (existing) return { job: existing, created: false };

    const db = await getDatabase();
    const now = Date.now();

    await db.runAsync(
      `INSERT OR IGNORE INTO jobs
        (id, asset_id, uri, local_uri, created_at, status, retries, next_attempt_at, updated_at)
       VALUES (?, ?, ?, ?, ?, 'pending', 0, 0, ?)`,
      [input.id, input.assetId, input.uri, input.localUri ?? null, input.createdAt, now]
    );

    const job = await this.findByAssetId(input.assetId);
    if (!job) throw new Error(`Failed to enqueue job for ${input.assetId}`);
    return { job, created: true };
  }

  async claimNext(now: number): Promise<ScreenshotJob | null> {
    const db = await getDatabase();

    // Single-threaded JS means a read-then-write claim is safe here; the guard
    // in the UPDATE still protects against a stale claim after a hot reload.
    const row = await db.getFirstAsync<JobRow>(
      `SELECT * FROM jobs
       WHERE status = 'pending' AND next_attempt_at <= ?
       ORDER BY created_at ASC LIMIT 1`,
      [now]
    );
    if (!row) return null;

    const result = await db.runAsync(
      `UPDATE jobs SET status = 'processing', updated_at = ? WHERE id = ? AND status = 'pending'`,
      [now, row.id]
    );
    if (result.changes === 0) return null;

    return { ...mapRow(row), status: 'processing' };
  }

  async update(id: string, patch: JobPatch): Promise<void> {
    const db = await getDatabase();
    const sets: string[] = [];
    const params: (string | number | null)[] = [];

    if (patch.status !== undefined) {
      sets.push('status = ?');
      params.push(patch.status);
    }
    if (patch.retries !== undefined) {
      sets.push('retries = ?');
      params.push(patch.retries);
    }
    if (patch.lastError !== undefined) {
      sets.push('last_error = ?');
      params.push(patch.lastError);
    }
    if (patch.nextAttemptAt !== undefined) {
      sets.push('next_attempt_at = ?');
      params.push(patch.nextAttemptAt);
    }
    if (patch.localUri !== undefined) {
      sets.push('local_uri = ?');
      params.push(patch.localUri);
    }

    if (!sets.length) return;

    sets.push('updated_at = ?');
    params.push(Date.now(), id);

    await db.runAsync(`UPDATE jobs SET ${sets.join(', ')} WHERE id = ?`, params);
  }

  async findByAssetId(assetId: string): Promise<ScreenshotJob | null> {
    const db = await getDatabase();
    const row = await db.getFirstAsync<JobRow>('SELECT * FROM jobs WHERE asset_id = ?', [assetId]);
    return row ? mapRow(row) : null;
  }

  async countByStatus(): Promise<Record<ScreenshotJobStatus, number>> {
    const db = await getDatabase();
    const rows = await db.getAllAsync<{ status: string; total: number }>(
      'SELECT status, COUNT(*) AS total FROM jobs GROUP BY status'
    );

    const counts: Record<ScreenshotJobStatus, number> = {
      pending: 0,
      processing: 0,
      completed: 0,
      failed: 0,
    };
    rows.forEach((row) => {
      if (row.status in counts) counts[row.status as ScreenshotJobStatus] = row.total;
    });
    return counts;
  }

  async requeueStale(olderThan: number): Promise<number> {
    const db = await getDatabase();
    const result = await db.runAsync(
      `UPDATE jobs SET status = 'pending', updated_at = ?
       WHERE status = 'processing' AND updated_at < ?`,
      [Date.now(), olderThan]
    );
    return result.changes;
  }

  async purgeCompleted(before: number): Promise<void> {
    const db = await getDatabase();
    await db.runAsync(`DELETE FROM jobs WHERE status = 'completed' AND updated_at < ?`, [before]);
  }

  async listFailed(limit: number): Promise<ScreenshotJob[]> {
    const db = await getDatabase();
    const rows = await db.getAllAsync<JobRow>(
      `SELECT * FROM jobs WHERE status = 'failed' ORDER BY updated_at DESC LIMIT ?`,
      [limit]
    );
    return rows.map(mapRow);
  }

  async removeByAssetId(assetId: string): Promise<void> {
    const db = await getDatabase();
    await db.runAsync('DELETE FROM jobs WHERE asset_id = ?', [assetId]);
  }

  async removeFailed(): Promise<void> {
    const db = await getDatabase();
    await db.runAsync(`DELETE FROM jobs WHERE status = 'failed'`);
  }
}

export const jobRepository: JobRepository = new SqliteJobRepository();
