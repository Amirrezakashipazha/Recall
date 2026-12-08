/**
 * Persian/English text primitives shared by the DateVision resolver.
 *
 * This mirrors `datevision_v2/resolver.py` — in particular Python's Unicode
 * `\w` semantics. JavaScript's `\w` is ASCII-only, so every word-boundary test
 * here uses an explicit character class instead of `\b`/`(?<!\w)`. That keeps
 * "مرداد" from matching inside "مردادی" exactly like the Python original.
 */

export const WEEKDAYS = ['دوشنبه', 'سه شنبه', 'چهارشنبه', 'پنجشنبه', 'جمعه', 'شنبه', 'یکشنبه'];

export const MONTHS = [
  'فروردین',
  'اردیبهشت',
  'خرداد',
  'تیر',
  'مرداد',
  'شهریور',
  'مهر',
  'آبان',
  'آذر',
  'دی',
  'بهمن',
  'اسفند',
];

export const EN_MONTHS = [
  'january',
  'february',
  'march',
  'april',
  'may',
  'june',
  'july',
  'august',
  'september',
  'october',
  'november',
  'december',
];

const FA_NUMBERS = ['یک', 'دو', 'سه', 'چهار', 'پنج', 'شش', 'هفت', 'هشت', 'نه', 'ده', 'یازده', 'دوازده'];
const EN_NUMBERS = ['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'];

export const NUMBERS: Record<string, number> = {};
for (let i = 0; i < 12; i++) {
  NUMBERS[FA_NUMBERS[i]] = i + 1;
  NUMBERS[EN_NUMBERS[i]] = i + 1;
}

/**
 * Number words ordered longest-first, so "یازده" wins over "یک" — the Python
 * regex relies on `(?!\w)` backtracking for this; sorting is explicit and safer.
 */
export const NUMBER_WORDS = Object.keys(NUMBERS).sort((a, b) => b.length - a.length);

const PERSIAN_DIGITS = '۰۱۲۳۴۵۶۷۸۹';
const ARABIC_DIGITS = '٠١٢٣٤٥٦٧٨٩';

/** Maps Persian (۰-۹) and Arabic-Indic (٠-٩) digits to ASCII. */
export function translateDigits(s: string): string {
  let out = '';
  for (const char of s) {
    const persian = PERSIAN_DIGITS.indexOf(char);
    if (persian >= 0) {
      out += String(persian);
      continue;
    }
    const arabic = ARABIC_DIGITS.indexOf(char);
    if (arabic >= 0) {
      out += String(arabic);
      continue;
    }
    out += char;
  }
  return out;
}

/** Characters that Python's Unicode `\w` would treat as part of a word. */
const WORD_CHAR = /[0-9A-Za-z_\u0600-\u06FF\u200C]/;

export function isWordChar(char: string | undefined): boolean {
  return char !== undefined && char !== '' && WORD_CHAR.test(char);
}

/** Character class matching a non-word character, for use inside lookaheads. */
export const NON_WORD_CLASS = '[^0-9A-Za-z_\\u0600-\\u06FF]';

/**
 * Mirrors `datevision_v2/resolver.py` `normalize()`:
 * digits, Arabic yeh/kaf, ZWNJ, bidi marks, Latin case and spaced weekday words.
 */
export function normalize(s: string): string {
  let out = translateDigits(s).replace(/ي/g, 'ی').replace(/ك/g, 'ک').replace(/\u200c/g, ' ');
  out = out.replace(/[\u200e\u200f\u061c\u202a-\u202e]/g, '').toLowerCase();

  // Python: r'\b(سه|یک|دو|چهار|پنج)\s+شنبه\b' -> "سه شنبه" stays, others join.
  out = out.replace(
    new RegExp(`(^|${NON_WORD_CLASS})(سه|یک|دو|چهار|پنج)\\s+شنبه(?=${NON_WORD_CLASS}|$)`, 'g'),
    (_match, prefix: string, word: string) => `${prefix}${word === 'سه' ? 'سه شنبه' : `${word}شنبه`}`
  );

  out = out.replace(/سه‌شنبه/g, 'سه شنبه');
  return out.split(/\s+/).filter(Boolean).join(' ');
}

export interface WordMatch {
  index: number;
  word: string;
}

/**
 * Mirrors `re.search(r'(?<!\w)(?:a|b|c)(?!\w)', s)` with the alternatives sorted
 * longest-first. Returns the leftmost match, preferring the longest word there.
 */
export function findWord(s: string, words: readonly string[]): WordMatch | null {
  const sorted = [...new Set(words)].sort((a, b) => b.length - a.length);
  if (sorted.length === 0) return null;

  for (let i = 0; i < s.length; i++) {
    if (i > 0 && isWordChar(s[i - 1])) continue;

    for (const word of sorted) {
      if (!s.startsWith(word, i)) continue;
      if (isWordChar(s[i + word.length])) continue;
      return { index: i, word };
    }
  }

  return null;
}

export function hasWord(s: string, words: readonly string[]): boolean {
  return findWord(s, words) !== null;
}

export function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
