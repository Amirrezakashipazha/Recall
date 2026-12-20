import type {
  PrivacyVerdict,
  ScreenshotAnalysis,
  ScreenshotCategory,
  ScreenshotRecord,
  ScreenshotStatus,
} from '@/types';

import { getDatabase } from './client';

export interface NewScreenshotInput {
  id: string;
  assetId: string;
  uri: string;
  localUri?: string | null;
  fileName?: string | null;
  width?: number | null;
  height?: number | null;
  byteSize?: number | null;
  createdAt: number;
  detectedAt: number;
  /** Defaults to `pending`. */
  status?: ScreenshotStatus;
}

export interface ScreenshotQuery {
  category?: ScreenshotCategory;
  categories?: ScreenshotCategory[];
  statuses?: ScreenshotStatus[];
  search?: string;
  needsAttention?: boolean;
  includeArchived?: boolean;
  limit?: number;
  offset?: number;
}

/**
 * Storage boundary for screenshots.
 *
 * Everything above this interface is storage-agnostic, which is what makes the
 * local-first / sync-later split possible without touching the UI.
 */
export interface ScreenshotRepository {
  /** Inserts on first sight, returns the existing row on a repeat detection. */
  insertIfAbsent(input: NewScreenshotInput): Promise<{ record: ScreenshotRecord; created: boolean }>;
  findById(id: string): Promise<ScreenshotRecord | null>;
  findByAssetId(assetId: string): Promise<ScreenshotRecord | null>;
  findByContentHash(hash: string): Promise<ScreenshotRecord | null>;
  list(query?: ScreenshotQuery): Promise<ScreenshotRecord[]>;
  update(id: string, patch: ScreenshotPatch): Promise<void>;
  countsByCategory(): Promise<Record<string, number>>;
  countCreatedSince(timestamp: number): Promise<number>;
  countNeedingAttention(): Promise<number>;
  pendingSync(limit: number): Promise<ScreenshotRecord[]>;
  markSynced(ids: string[], syncedAt: number): Promise<void>;
  remove(id: string): Promise<void>;
}

export interface ScreenshotPatch {
  status?: ScreenshotStatus;
  privacy?: PrivacyVerdict;
  privacyReason?: string | null;
  contentHash?: string | null;
  localUri?: string | null;
  analysis?: ScreenshotAnalysis | null;
  needsAttention?: boolean;
  attentionResolvedAt?: number | null;
  archivedAt?: number | null;
  syncedAt?: number | null;
}

interface ScreenshotRow {
  id: string;
  asset_id: string;
  uri: string;
  local_uri: string | null;
  file_name: string | null;
  width: number | null;
  height: number | null;
  byte_size: number | null;
  created_at: number;
  detected_at: number;
  content_hash: string | null;
  status: string;
  privacy: string;
  privacy_reason: string | null;
  title: string | null;
  summary: string | null;
  category: string | null;
  confidence: number | null;
  likely_intent: string | null;
  tags: string;
  analysis: string | null;
  needs_attention: number;
  attention_resolved_at: number | null;
  archived_at: number | null;
  synced_at: number | null;
  updated_at: number;
}

function parseJson<T>(value: string | null, fallback: T): T {
  if (!value) return fallback;
  try {
    return JSON.parse(value) as T;
  } catch {
    return fallback;
  }
}

function mapRow(row: ScreenshotRow): ScreenshotRecord {
  return {
    id: row.id,
    assetId: row.asset_id,
    uri: row.uri,
    localUri: row.local_uri,
    fileName: row.file_name,
    width: row.width,
    height: row.height,
    byteSize: row.byte_size,
    createdAt: row.created_at,
    detectedAt: row.detected_at,
    contentHash: row.content_hash,
    status: row.status as ScreenshotStatus,
    privacy: row.privacy as PrivacyVerdict,
    privacyReason: row.privacy_reason,
    title: row.title,
    summary: row.summary,
    category: (row.category as ScreenshotCategory | null) ?? null,
    confidence: row.confidence,
    likelyIntent: row.likely_intent,
    tags: parseJson<string[]>(row.tags, []),
    analysis: parseJson<ScreenshotAnalysis | null>(row.analysis, null),
    needsAttention: row.needs_attention === 1,
    attentionResolvedAt: row.attention_resolved_at,
    archivedAt: row.archived_at,
    syncedAt: row.synced_at,
    updatedAt: row.updated_at,
  };
}

const SELECT = 'SELECT * FROM screenshots';

class SqliteScreenshotRepository implements ScreenshotRepository {
  async insertIfAbsent(
    input: NewScreenshotInput
  ): Promise<{ record: ScreenshotRecord; created: boolean }> {
    const existing = await this.findByAssetId(input.assetId);
    if (existing) return { record: existing, created: false };

    const db = await getDatabase();
    const now = Date.now();

    await db.runAsync(
      `INSERT OR IGNORE INTO screenshots
        (id, asset_id, uri, local_uri, file_name, width, height, byte_size,
         created_at, detected_at, status, privacy, tags, needs_attention, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'unknown', '[]', 0, ?)`,
      [
        input.id,
        input.assetId,
        input.uri,
        input.localUri ?? null,
        input.fileName ?? null,
        input.width ?? null,
        input.height ?? null,
        input.byteSize ?? null,
        input.createdAt,
        input.detectedAt,
        input.status ?? 'pending',
        now,
      ]
    );

    const record = await this.findByAssetId(input.assetId);
    if (!record) throw new Error(`Failed to persist screenshot ${input.assetId}`);
    return { record, created: true };
  }

  async findById(id: string): Promise<ScreenshotRecord | null> {
    const db = await getDatabase();
    const row = await db.getFirstAsync<ScreenshotRow>(`${SELECT} WHERE id = ?`, [id]);
    return row ? mapRow(row) : null;
  }

  async findByAssetId(assetId: string): Promise<ScreenshotRecord | null> {
    const db = await getDatabase();
    const row = await db.getFirstAsync<ScreenshotRow>(`${SELECT} WHERE asset_id = ?`, [assetId]);
    return row ? mapRow(row) : null;
  }

  async findByContentHash(hash: string): Promise<ScreenshotRecord | null> {
    const db = await getDatabase();
    const row = await db.getFirstAsync<ScreenshotRow>(`${SELECT} WHERE content_hash = ?`, [hash]);
    return row ? mapRow(row) : null;
  }

  async list(query: ScreenshotQuery = {}): Promise<ScreenshotRecord[]> {
    const db = await getDatabase();
    const where: string[] = [];
    const params: (string | number)[] = [];

    if (!query.includeArchived) where.push('archived_at IS NULL');

    if (query.category) {
      where.push('category = ?');
      params.push(query.category);
    }

    if (query.categories?.length) {
      where.push(`category IN (${query.categories.map(() => '?').join(', ')})`);
      params.push(...query.categories);
    }

    if (query.statuses?.length) {
      where.push(`status IN (${query.statuses.map(() => '?').join(', ')})`);
      params.push(...query.statuses);
    }

    if (query.needsAttention) {
      where.push('needs_attention = 1 AND attention_resolved_at IS NULL');
    }

    if (query.search?.trim()) {
      const term = `%${query.search.trim().toLowerCase()}%`;
      where.push(
        '(lower(coalesce(title, \'\')) LIKE ? OR lower(coalesce(summary, \'\')) LIKE ? OR lower(tags) LIKE ? OR lower(coalesce(analysis, \'\')) LIKE ?)'
      );
      params.push(term, term, term, term);
    }

    const clause = where.length ? ` WHERE ${where.join(' AND ')}` : '';
    const limit = query.limit ?? 200;
    const offset = query.offset ?? 0;

    const rows = await db.getAllAsync<ScreenshotRow>(
      `${SELECT}${clause} ORDER BY created_at DESC LIMIT ? OFFSET ?`,
      [...params, limit, offset]
    );

    return rows.map(mapRow);
  }

  async update(id: string, patch: ScreenshotPatch): Promise<void> {
    const db = await getDatabase();
    const sets: string[] = [];
    const params: (string | number | null)[] = [];

    const push = (column: string, value: string | number | null) => {
      sets.push(`${column} = ?`);
      params.push(value);
    };

    if (patch.status !== undefined) push('status', patch.status);
    if (patch.privacy !== undefined) push('privacy', patch.privacy);
    if (patch.privacyReason !== undefined) push('privacy_reason', patch.privacyReason);
    if (patch.contentHash !== undefined) push('content_hash', patch.contentHash);
    if (patch.localUri !== undefined) push('local_uri', patch.localUri);
    if (patch.needsAttention !== undefined) push('needs_attention', patch.needsAttention ? 1 : 0);
    if (patch.attentionResolvedAt !== undefined) {
      push('attention_resolved_at', patch.attentionResolvedAt);
    }
    if (patch.archivedAt !== undefined) push('archived_at', patch.archivedAt);
    if (patch.syncedAt !== undefined) push('synced_at', patch.syncedAt);

    if (patch.analysis !== undefined) {
      const analysis = patch.analysis;
      push('analysis', analysis ? JSON.stringify(analysis) : null);
      push('title', analysis?.title ?? null);
      push('summary', analysis?.summary ?? null);
      push('category', analysis?.category ?? null);
      push('confidence', analysis?.confidence ?? null);
      push('likely_intent', analysis?.likelyIntent ?? null);
      push('tags', JSON.stringify(analysis?.tags ?? []));
    }

    if (!sets.length) return;

    push('updated_at', Date.now());
    params.push(id);

    await db.runAsync(`UPDATE screenshots SET ${sets.join(', ')} WHERE id = ?`, params);
  }

  async countsByCategory(): Promise<Record<string, number>> {
    const db = await getDatabase();
    const rows = await db.getAllAsync<{ category: string | null; total: number }>(
      `SELECT category, COUNT(*) AS total FROM screenshots
       WHERE archived_at IS NULL AND category IS NOT NULL
       GROUP BY category`
    );

    return rows.reduce<Record<string, number>>((acc, row) => {
      if (row.category) acc[row.category] = row.total;
      return acc;
    }, {});
  }

  async countCreatedSince(timestamp: number): Promise<number> {
    const db = await getDatabase();
    const row = await db.getFirstAsync<{ total: number }>(
      `SELECT COUNT(*) AS total FROM screenshots WHERE detected_at >= ? AND status != 'awaiting'`,
      [timestamp]
    );
    return row?.total ?? 0;
  }

  async countNeedingAttention(): Promise<number> {
    const db = await getDatabase();
    const row = await db.getFirstAsync<{ total: number }>(
      `SELECT COUNT(*) AS total FROM screenshots
       WHERE needs_attention = 1 AND attention_resolved_at IS NULL AND archived_at IS NULL`
    );
    return row?.total ?? 0;
  }

  async pendingSync(limit: number): Promise<ScreenshotRecord[]> {
    const db = await getDatabase();
    const rows = await db.getAllAsync<ScreenshotRow>(
      `${SELECT} WHERE status = 'analyzed' AND (synced_at IS NULL OR synced_at < updated_at)
       ORDER BY updated_at ASC LIMIT ?`,
      [limit]
    );
    return rows.map(mapRow);
  }

  async markSynced(ids: string[], syncedAt: number): Promise<void> {
    if (!ids.length) return;
    const db = await getDatabase();
    await db.runAsync(
      `UPDATE screenshots SET synced_at = ? WHERE id IN (${ids.map(() => '?').join(', ')})`,
      [syncedAt, ...ids]
    );
  }

  async remove(id: string): Promise<void> {
    const db = await getDatabase();
    await db.runAsync('DELETE FROM screenshots WHERE id = ?', [id]);
  }
}

export const screenshotRepository: ScreenshotRepository = new SqliteScreenshotRepository();
