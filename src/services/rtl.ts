import { DevSettings, I18nManager, Platform } from 'react-native';
import * as Updates from 'expo-updates';

import { isRTLLanguage, type Language } from '@/localization/languages';
import { keyValueStore } from '@/services/database';
import { log } from '@/services/logger';

const RELOADED_FOR_KEY = 'rtl.reloadedFor';

/**
 * Recall's layout direction follows the chosen language, not just the device
 * locale — a Farsi-speaking user on an English phone still needs RTL.
 *
 * React Native bakes writing direction into the native layout tree at launch,
 * so a mismatch can only be fixed by reloading, never by re-rendering. On web
 * there is no native tree to rebuild — the `dir` attribute takes effect
 * immediately, so no reload is needed there.
 *
 * Some hosts (Expo Go among them) drop the forced direction on reload. The
 * direction we last reloaded for is therefore stored, and a reload that did not
 * help is never repeated: a mirrored layout beats an endless restart.
 *
 * Returns `true` when a reload was triggered.
 */
export async function syncLayoutDirection(language: Language): Promise<boolean> {
  const shouldBeRTL = isRTLLanguage(language);

  if (Platform.OS === 'web') {
    if (typeof document !== 'undefined') {
      document.documentElement.dir = shouldBeRTL ? 'rtl' : 'ltr';
      document.documentElement.lang = language;
    }
    return false;
  }

  const direction = shouldBeRTL ? 'rtl' : 'ltr';
  const reloadedFor = await keyValueStore.get<string | null>(RELOADED_FOR_KEY, null);

  if (I18nManager.isRTL === shouldBeRTL) {
    if (reloadedFor !== null) await keyValueStore.set(RELOADED_FOR_KEY, null);
    return false;
  }

  if (reloadedFor === direction) {
    log.warn('rtl', `layout is still not ${direction} after a reload, continuing without it`);
    return false;
  }

  // Stored before reloading, since nothing after the reload is sure to run.
  await keyValueStore.set(RELOADED_FOR_KEY, direction);

  I18nManager.allowRTL(shouldBeRTL);
  I18nManager.forceRTL(shouldBeRTL);

  log.info('rtl', `reloading once to switch layout to ${direction}`);

  try {
    await Updates.reloadAsync();
    return true;
  } catch (error) {
    log.warn('rtl', 'Updates.reloadAsync unavailable, falling back to DevSettings.reload', error);
  }

  // Expo Go and some dev-client configurations don't support Updates.reloadAsync.
  DevSettings.reload?.('Language changed');
  return true;
}
