import { create } from 'zustand';

import { screenshotRepository } from '@/services/database';
import { log } from '@/services/logger';
import type { ScreenshotCategory, ScreenshotRecord } from '@/types';

const RECENT_LIMIT = 60;

interface LibraryState {
  recent: ScreenshotRecord[];
  attention: ScreenshotRecord[];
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
}

function startOfToday(): number {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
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
  countsByCategory: {},
  organizedToday: 0,
  loading: false,
  lastRefreshedAt: null,

  async refresh() {
    set({ loading: true });
    try {
      const [recent, attention, countsByCategory, organizedToday] = await Promise.all([
        screenshotRepository.list({ limit: RECENT_LIMIT }),
        screenshotRepository.list({ needsAttention: true, limit: 20 }),
        screenshotRepository.countsByCategory(),
        screenshotRepository.countCreatedSince(startOfToday()),
      ]);

      set({
        recent,
        attention,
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
    await screenshotRepository.remove(id);
    await get().refresh();
  },
}));
