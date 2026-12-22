import { create } from 'zustand';

import { formatClock } from '@/localization/datetime';
import { translate } from '@/localization/i18n';
import { detectDeviceLanguage } from '@/localization/languages';
import { keyValueStore } from '@/services/database';
import { log } from '@/services/logger';
import { syncLayoutDirection } from '@/services/rtl';
import type { Language, PauseState, RecallSettings } from '@/types';

const STORAGE_KEY = 'settings.v1';

const DEFAULTS: RecallSettings = {
  automaticDetection: true,
  askBeforeAnalysing: true,
  notifications: true,
  sensitiveContentProtection: true,
  cloudAnalysis: true,
  cloudSync: false,
  onboardingCompleted: false,
  pause: null,
  language: 'en',
};

interface SettingsState extends RecallSettings {
  hydrated: boolean;
  hydrate(): Promise<void>;
  update(patch: Partial<RecallSettings>): Promise<void>;
  pauseFor(option: PauseOption): Promise<void>;
  resume(): Promise<void>;
  setLanguage(language: Language): Promise<void>;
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
    // No stored language means a genuinely first run — pick a sensible
    // default from the device rather than always starting in English.
    const language = stored.language ?? detectDeviceLanguage();
    set({ ...DEFAULTS, ...stored, language, hydrated: true });
    await syncLayoutDirection(language);
  },

  async update(patch) {
    set(patch);
    const {
      hydrated: _hydrated,
      hydrate: _h,
      update: _u,
      pauseFor: _p,
      resume: _r,
      setLanguage: _sl,
      ...rest
    } = get();
    await keyValueStore.set(STORAGE_KEY, rest);
    log.debug('settings', `updated ${Object.keys(patch).join(', ')}`);
  },

  async pauseFor(option) {
    await get().update({ pause: pauseUntil(option) });
  },

  async resume() {
    await get().update({ pause: null });
  },

  async setLanguage(language) {
    await get().update({ language });
    await syncLayoutDirection(language);
  },
}));

/** Reads settings outside React — the processing pipeline runs without a tree. */
export function currentSettings(): RecallSettings {
  const {
    automaticDetection,
    askBeforeAnalysing,
    notifications,
    sensitiveContentProtection,
    cloudAnalysis,
    cloudSync,
    onboardingCompleted,
    pause,
    language,
  } = useSettingsStore.getState();
  return {
    automaticDetection,
    askBeforeAnalysing,
    notifications,
    sensitiveContentProtection,
    cloudAnalysis,
    cloudSync,
    onboardingCompleted,
    pause,
    language,
  };
}

/** A pause with an expired deadline is no longer a pause. */
export function isPaused(settings: RecallSettings = currentSettings()): boolean {
  const { pause } = settings;
  if (!pause) return false;
  if (pause.until === null) return true;
  return pause.until > Date.now();
}

export function describePause(pause: PauseState | null, language: Language): string | null {
  if (!pause) return null;
  if (pause.until === null) return translate(language, 'settings.pausedIndefinite');
  if (pause.until <= Date.now()) return null;

  const time = formatClock(new Date(pause.until), language);
  return translate(language, 'settings.pausedUntil', { time });
}
