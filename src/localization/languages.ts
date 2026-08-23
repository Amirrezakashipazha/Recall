import * as Localization from 'expo-localization';

export type Language = 'en' | 'fa';

export const LANGUAGES: Language[] = ['en', 'fa'];

interface LanguageMeta {
  /** Shown in the language's own script, so a user can find it regardless of the app's current language. */
  nativeLabel: string;
  direction: 'ltr' | 'rtl';
}

export const LANGUAGE_META: Record<Language, LanguageMeta> = {
  en: { nativeLabel: 'English', direction: 'ltr' },
  fa: { nativeLabel: 'فارسی', direction: 'rtl' },
};

export function isRTLLanguage(language: Language): boolean {
  return LANGUAGE_META[language].direction === 'rtl';
}

/** Best-effort language from the device's locale list. Falls back to English. */
export function detectDeviceLanguage(): Language {
  try {
    const locales = Localization.getLocales();
    return locales.some((locale) => locale.languageCode === 'fa') ? 'fa' : 'en';
  } catch {
    return 'en';
  }
}
