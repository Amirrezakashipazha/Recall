import { useCallback } from 'react';

import { translate, type Params, type TranslationKey } from '@/localization/i18n';
import { isRTLLanguage } from '@/localization/languages';
import { useSettingsStore } from '@/store/settingsStore';

/**
 * Recall's translation hook.
 *
 * `t` re-renders whenever the language changes because it closes over the
 * `language` value read from the store — components don't need to subscribe
 * to anything else.
 */
export function useTranslation() {
  const language = useSettingsStore((state) => state.language);
  const setLanguage = useSettingsStore((state) => state.setLanguage);

  const t = useCallback(
    (key: TranslationKey | (string & {}), params?: Params) => translate(language, key, params),
    [language]
  );

  return { t, language, isRTL: isRTLLanguage(language), setLanguage };
}
