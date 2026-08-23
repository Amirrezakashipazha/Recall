import { DevSettings, I18nManager, Platform } from 'react-native';
import * as Updates from 'expo-updates';

import { isRTLLanguage, type Language } from '@/localization/languages';
import { log } from '@/services/logger';

/**
 * Recall's layout direction follows the chosen language, not just the device
 * locale — a Farsi-speaking user on an English phone still needs RTL.
 *
 * React Native bakes writing direction into the native layout tree at launch,
 * so a mismatch can only be fixed by reloading, never by re-rendering. On web
 * there is no native tree to rebuild — the `dir` attribute takes effect
 * immediately, so no reload is needed there.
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

  if (I18nManager.isRTL === shouldBeRTL) return false;

  I18nManager.allowRTL(shouldBeRTL);
  I18nManager.forceRTL(shouldBeRTL);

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
