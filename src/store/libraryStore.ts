import { create } from 'zustand';

import ScreenshotMonitor from '@modules/screenshot-monitor';

import { jobRepository, screenshotRepository } from '@/services/database';
import { log } from '@/services/logger';
import { clearTrace } from '@/services/screenshots/trace';
import type { ScreenshotCategory, ScreenshotRecord } from '@/types';

const RECENT_LIMIT = 60;

interface LibraryState {
  recent: ScreenshotRecord[];
  attention: ScreenshotRecord[];
  /** New screenshots the user has not yet said yes or no to. */
  awaiting: ScreenshotRecord[];
  countsByCategory: Record<string, number>;
  organizedToday: number;
  loading: boolean;
  lastRefreshedAt: number | null;

  refresh(): Promise<void>;
  listByCategory(category: ScreenshotCategory): Promise<ScreenshotRecord[]>;
  search(term: string): Promise<ScreenshotRecord[]>;
  resolveAttention(id: string): Promise<void>;
  archive(id: string): Promise<void>;
  remove(id: string): Promise<void>;
  removeMany(ids: string[]): Promise<void>;
  /** Swiped away: hidden from every list at once. */
  hiddenIds: string[];
  /** The delete that can still be undone. */
  pendingDelete: string | null;
  requestDelete(id: string): void;
  undoDelete(): void;
  commitDelete(): Promise<void>;
  /** Every screenshot that is not archived, not just the loaded page. */
  listAll(): Promise<ScreenshotRecord[]>;
  allIds(): Promise<string[]>;
}

function startOfToday(): number {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
}

async function removeRecord(id: string): Promise<void> {
  const record = await screenshotRepository.findById(id);
  if (record) {
    // Otherwise an unfinished screenshot is picked up again on the next
    // catch-up, or its orphaned job shows up in Inbox as a failure.
    await ScreenshotMonitor.markProcessed(record.assetId);
    await jobRepository.removeByAssetId(record.assetId);
    await clearTrace(record.assetId);
  }
  await screenshotRepository.remove(id);
}

/**
 * Read model for the UI.
 *
 * Screens never query SQLite directly — they read this and it is refreshed
 * whenever the processing queue settles, so a screenshot appears on Home without
 * anyone pulling to refresh.
 */
export const useLibraryStore = create<LibraryState>((set, get) => ({
  recent: [],
  attention: [],
  awaiting: [],
  countsByCategory: {},
  organizedToday: 0,
  loading: false,
  lastRefreshedAt: null,
  hiddenIds: [],
  pendingDelete: null,

  requestDelete(id) {
    // Only one delete can be undone, so an earlier one becomes final now.
    void get().commitDelete();
    set((state) => ({ hiddenIds: [...state.hiddenIds, id], pendingDelete: id }));
  },

  undoDelete() {
    const id = get().pendingDelete;
    if (!id) return;
    set((state) => ({
      hiddenIds: state.hiddenIds.filter((hidden) => hidden !== id),
      pendingDelete: null,
    }));
  },

  async commitDelete() {
    const id = get().pendingDelete;
    if (!id) return;
    set({ pendingDelete: null });
    await get().remove(id);
  },

  async refresh() {
    set({ loading: true });
    try {
      const [recent, attention, awaiting, countsByCategory, organizedToday] = await Promise.all([
        screenshotRepository.list({ limit: RECENT_LIMIT }),
        screenshotRepository.list({ needsAttention: true, limit: 20 }),
        screenshotRepository.list({ statuses: ['awaiting'], limit: 50 }),
        screenshotRepository.countsByCategory(),
        screenshotRepository.countCreatedSince(startOfToday()),
      ]);

      set({
        recent,
        attention,
        awaiting,
        countsByCategory,
        organizedToday,
        loading: false,
        lastRefreshedAt: Date.now(),
      });
    } catch (error) {
      log.error('library', 'refresh failed', error);
      set({ loading: false });
    }
  },

  async listByCategory(category) {
    return screenshotRepository.list({ category, limit: 200 });
  },

  async search(term) {
    if (!term.trim()) return [];
    return screenshotRepository.list({ search: term, limit: 60 });
  },

  async resolveAttention(id) {
    await screenshotRepository.update(id, {
      needsAttention: false,
      attentionResolvedAt: Date.now(),
    });
    await get().refresh();
  },

  async archive(id) {
    await screenshotRepository.update(id, {
      archivedAt: Date.now(),
      needsAttention: false,
      attentionResolvedAt: Date.now(),
    });
    await get().refresh();
  },

  async remove(id) {
    await removeRecord(id);
    await get().refresh();
  },

  async removeMany(ids) {
    for (const id of ids) await removeRecord(id);
    await get().refresh();
  },

  async listAll() {
    return screenshotRepository.list({ limit: 1_000_000 });
  },

  async allIds() {
    const records = await get().listAll();
    return records.map((record) => record.id);
  },
}));
