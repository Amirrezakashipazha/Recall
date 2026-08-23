import en from './translations/en.json';
import fa from './translations/fa.json';
import { faDigits } from './datetime';
import type { Language } from './languages';

const DICTIONARIES: Record<Language, unknown> = { en, fa };

export type Params = Record<string, string | number>;

// ---------------------------------------------------------------- key types

/** Every dot-path that resolves to a string in en.json, e.g. "settings.title". */
type DotPaths<T, Prefix extends string = ''> = T extends string
  ? Prefix extends `${string}.`
    ? `${Prefix}${never}`
    : never
  : {
      [K in keyof T & string]: T[K] extends string
        ? `${Prefix}${K}`
        : DotPaths<T[K], `${Prefix}${K}.`>;
    }[keyof T & string];

export type TranslationKey = DotPaths<typeof en>;

// -------------------------------------------------------------------- core

function resolve(dict: unknown, path: string): unknown {
  return path
    .split('.')
    .reduce<unknown>(
      (node, part) => (node && typeof node === 'object' ? (node as Record<string, unknown>)[part] : undefined),
      dict
    );
}

function interpolate(template: string, params: Params | undefined, language: Language): string {
  if (!params) return template;
  return template.replace(/\{\{(\w+)\}\}/g, (match, name: string) => {
    const value = params[name];
    if (value === undefined) return match;
    if (typeof value === 'number' && language === 'fa') return faDigits(value);
    return String(value);
  });
}

/**
 * Looks up `key` in `language`'s dictionary and interpolates `params`.
 *
 * When `params.count` is a number, Recall first tries `${key}_one` /
 * `${key}_other` (the i18next plural convention) before falling back to the
 * bare key. Farsi nouns do not inflect for number, so its `_one` and
 * `_other` entries are usually identical text — only the digits (rendered in
 * Persian numerals) change.
 */
export function translate(language: Language, key: TranslationKey | (string & {}), params?: Params): string {
  const dict = DICTIONARIES[language] ?? DICTIONARIES.en;
  let lookupKey: string = key;

  if (params && typeof params.count === 'number') {
    const pluralKey = `${key}_${params.count === 1 ? 'one' : 'other'}`;
    if (typeof resolve(dict, pluralKey) === 'string') lookupKey = pluralKey;
  }

  let template = resolve(dict, lookupKey);

  // A missing Farsi string (or a typo) shows English rather than a raw key —
  // an untranslated screen is a smaller problem than a broken one.
  if (typeof template !== 'string' && language !== 'en') {
    template = resolve(DICTIONARIES.en, lookupKey);
  }

  if (typeof template !== 'string') {
    if (__DEV__) console.warn(`[i18n] missing key "${lookupKey}"`);
    return key;
  }

  return interpolate(template, params, language);
}
