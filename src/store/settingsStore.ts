import { create } from 'zustand';

import { keyValueStore } from '@/services/database';
import { log } from '@/services/logger';
import type { PauseState, RecallSettings } from '@/types';

const STORAGE_KEY = 'settings.v1';

const DEFAULTS: RecallSettings = {
  automaticDetection: true,
  notifications: true,
  sensitiveContentProtection: true,
  cloudSync: false,
  onboardingCompleted: false,
  pause: null,
};

interface SettingsState extends RecallSettings {
  hydrated: boolean;
  hydrate(): Promise<void>;
  update(patch: Partial<RecallSettings>): Promise<void>;
  pauseFor(option: PauseOption): Promise<void>;
  resume(): Promise<void>;
}

export type PauseOption = 'hour' | 'tomorrow' | 'indefinite';

function pauseUntil(option: PauseOption): PauseState {
  if (option === 'hour') return { until: Date.now() + 3_600_000 };

  if (option === 'tomorrow') {
    const tomorrow = new Date();
    tomorrow.setDate(tomorrow.getDate() + 1);
    tomorrow.setHours(6, 0, 0, 0);
    return { until: tomorrow.getTime() };
  }

  return { until: null };
}

export const useSettingsStore = create<SettingsState>((set, get) => ({
  ...DEFAULTS,
  hydrated: false,

  async hydrate() {
    const stored = await keyValueStore.get<Partial<RecallSettings>>(STORAGE_KEY, {});
    set({ ...DEFAULTS, ...stored, hydrated: true });
  },

  async update(patch) {
    set(patch);
    const { hydrated: _hydrated, hydrate: _h, update: _u, pauseFor: _p, resume: _r, ...rest } =
      get();
    await keyValueStore.set(STORAGE_KEY, rest);
    log.debug('settings', `updated ${Object.keys(patch).join(', ')}`);
  },

  async pauseFor(option) {
    await get().update({ pause: pauseUntil(option) });
  },

  async resume() {
    await get().update({ pause: null });
  },
}));

/** Reads settings outside React — the processing pipeline runs without a tree. */
export function currentSettings(): RecallSettings {
  const { automaticDetection, notifications, sensitiveContentProtection, cloudSync, onboardingCompleted, pause } =
    useSettingsStore.getState();
  return {
    automaticDetection,
    notifications,
    sensitiveContentProtection,
    cloudSync,
    onboardingCompleted,
    pause,
  };
}

/** A pause with an expired deadline is no longer a pause. */
export function isPaused(settings: RecallSettings = currentSettings()): boolean {
  const { pause } = settings;
  if (!pause) return false;
  if (pause.until === null) return true;
  return pause.until > Date.now();
}

export function describePause(pause: PauseState | null): string | null {
  if (!pause) return null;
  if (pause.until === null) return 'Paused until you turn it back on';
  if (pause.until <= Date.now()) return null;

  const until = new Date(pause.until);
  return `Paused until ${until.toLocaleTimeString(undefined, {
    hour: 'numeric',
    minute: '2-digit',
  })}`;
}
