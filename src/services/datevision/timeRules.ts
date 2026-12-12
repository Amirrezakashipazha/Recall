/**
 * Port of the regexes and OCR-time checks at the top of ai_analyse.py.
 * `\w` is written as an explicit Unicode class, as in resolver.ts.
 */
import { EN_MONTHS, MONTHS, normalize } from './resolver';

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');

const MONTH = [...MONTHS, ...EN_MONTHS].map(escapeRe).join('|');

/** A standalone date line: "12 Farvardin 1405", "Dec 25, 2026", "1405-01-15". */
export const DATE_ONLY_SOURCE =
  `(?:\\d{1,2}\\s+(?:${MONTH})(?:\\s+\\d{4})?` +
  `|(?:${MONTH})\\s+\\d{1,2}(?:,?\\s+\\d{4})?` +
  `|\\d{4}[-/]\\d{1,2}[-/]\\d{1,2})`;

export const DATE_ONLY_RE = new RegExp(`^${DATE_ONLY_SOURCE}$`, 'u');

/** A clock (HH:MM) not glued to other word characters or colons. */
const CLOCK_SOURCE = '(?<![\\p{L}\\p{N}_:])([0-9]{1,2}):([0-9]{2})(?![\\p{L}\\p{N}_:])';

/** The token after "ساعت" / "at" — where OCR tends to garble the time. */
export const TIME_TOKEN_SOURCE = '(?<![\\p{L}\\p{N}_])(?:ساعت|at)\\s+([\\p{L}\\p{N}_:;]+)';

/** Valid (hour, minute) pairs in the text, as "H:MM" keys. Python valid_clocks(). */
export function clockPairs(text: string): Set<string> {
  const found = new Set<string>();
  const re = new RegExp(CLOCK_SOURCE, 'gu');
  const s = normalize(text);
  let m: RegExpExecArray | null;
  while ((m = re.exec(s)) !== null) {
    const h = Number(m[1]);
    const min = Number(m[2]);
    if (h < 24 && min < 60) found.add(`${h}:${min}`);
  }
  return found;
}

/** The time token contains ":" or ";" but no valid clock — the OCR read is garbled. Python suspicious(). */
export function isSuspicious(text: string): boolean {
  const s = normalize(text);
  const m = new RegExp(TIME_TOKEN_SOURCE, 'u').exec(s);
  if (!m) return false;
  const token = m[1];
  return (token.includes(':') || token.includes(';')) && clockPairs(token).size === 0;
}
