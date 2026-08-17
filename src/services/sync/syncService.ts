import * as Network from 'expo-network';

import { screenshotRepository } from '@/services/database';
import { log } from '@/services/logger';
import { currentSettings } from '@/store/settingsStore';
import type { ScreenshotRecord } from '@/types';

import { getSupabase } from './supabaseClient';

const BATCH_SIZE = 25;
const TABLE = 'screenshots';

export interface SyncResult {
  pushed: number;
  skipped: 'disabled' | 'offline' | 'unconfigured' | null;
}

/**
 * Mirrors analysed screenshots to Supabase.
 *
 * Strictly one-directional and strictly optional: the local database stays the
 * source of truth, so losing the network — or never configuring a project at
 * all — costs nothing but a backup.
 */
export const syncService = {
  async push(): Promise<SyncResult> {
    if (!currentSettings().cloudSync) {
      return { pushed: 0, skipped: 'disabled' };
    }

    const supabase = getSupabase();
    if (!supabase) {
      return { pushed: 0, skipped: 'unconfigured' };
    }

    const network = await Network.getNetworkStateAsync();
    if (!network.isInternetReachable) {
      return { pushed: 0, skipped: 'offline' };
    }

    const pending = await screenshotRepository.pendingSync(BATCH_SIZE);
    if (!pending.length) return { pushed: 0, skipped: null };

    const { error } = await supabase.from(TABLE).upsert(pending.map(toRow), {
      onConflict: 'id',
    });

    if (error) {
      // Nothing is marked synced, so the next run retries the same rows.
      log.warn('sync', `push failed: ${error.message}`);
      return { pushed: 0, skipped: null };
    }

    await screenshotRepository.markSynced(
      pending.map((record) => record.id),
      Date.now()
    );

    log.info('sync', `pushed ${pending.length} screenshots`);
    return { pushed: pending.length, skipped: null };
  },
};

/**
 * Only derived metadata leaves the device — never the screenshot itself.
 * Uploading the image would need explicit, separate consent.
 */
function toRow(record: ScreenshotRecord) {
  return {
    id: record.id,
    asset_id: record.assetId,
    created_at: new Date(record.createdAt).toISOString(),
    detected_at: new Date(record.detectedAt).toISOString(),
    title: record.title,
    summary: record.summary,
    category: record.category,
    confidence: record.confidence,
    likely_intent: record.likelyIntent,
    tags: record.tags,
    analysis: record.analysis,
    needs_attention: record.needsAttention,
    updated_at: new Date(record.updatedAt).toISOString(),
  };
}
