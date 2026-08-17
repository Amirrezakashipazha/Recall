/**
 * Ordered schema migrations. Each entry is applied once, tracked by
 * `PRAGMA user_version`, so adding a step is always append-only.
 */
export const MIGRATIONS: string[] = [
  // 1 — screenshots, jobs and a small key/value store.
  `
  CREATE TABLE IF NOT EXISTS screenshots (
    id TEXT PRIMARY KEY NOT NULL,
    asset_id TEXT NOT NULL UNIQUE,
    uri TEXT NOT NULL,
    local_uri TEXT,
    file_name TEXT,
    width INTEGER,
    height INTEGER,
    byte_size INTEGER,
    created_at INTEGER NOT NULL,
    detected_at INTEGER NOT NULL,
    content_hash TEXT,
    status TEXT NOT NULL,
    privacy TEXT NOT NULL DEFAULT 'unknown',
    privacy_reason TEXT,
    title TEXT,
    summary TEXT,
    category TEXT,
    confidence REAL,
    likely_intent TEXT,
    tags TEXT NOT NULL DEFAULT '[]',
    analysis TEXT,
    needs_attention INTEGER NOT NULL DEFAULT 0,
    attention_resolved_at INTEGER,
    archived_at INTEGER,
    synced_at INTEGER,
    updated_at INTEGER NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_screenshots_created_at ON screenshots (created_at DESC);
  CREATE INDEX IF NOT EXISTS idx_screenshots_category ON screenshots (category);
  CREATE INDEX IF NOT EXISTS idx_screenshots_attention ON screenshots (needs_attention, attention_resolved_at);
  CREATE INDEX IF NOT EXISTS idx_screenshots_content_hash ON screenshots (content_hash);

  CREATE TABLE IF NOT EXISTS jobs (
    id TEXT PRIMARY KEY NOT NULL,
    asset_id TEXT NOT NULL UNIQUE,
    uri TEXT NOT NULL,
    local_uri TEXT,
    created_at INTEGER NOT NULL,
    status TEXT NOT NULL,
    retries INTEGER NOT NULL DEFAULT 0,
    last_error TEXT,
    next_attempt_at INTEGER NOT NULL DEFAULT 0,
    updated_at INTEGER NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_jobs_status ON jobs (status, next_attempt_at);

  CREATE TABLE IF NOT EXISTS kv (
    key TEXT PRIMARY KEY NOT NULL,
    value TEXT NOT NULL
  );
  `,
];
