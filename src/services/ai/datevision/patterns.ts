/**
 * Port of the regex/geometry helpers from `ai_analyse.py` (DateVision V4).
 *
 * These decide which OCR lines are chat date separators, which are UI noise,
 * and which carry a malformed clock that deserves a second OCR pass.
 */

import { resolve } from './resolver';
import { EN_MONTHS, escapeRegExp, findWord, MONTHS, normalize } from './text';

export interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export interface OcrRow {
  text: string;
  box: Box;
  confidence: number;
}

const MONTH_ALTERNATION = [...MONTHS, ...EN_MONTHS]
  .sort((a, b) => b.length - a.length)
  .map(escapeRegExp)
  .join('|');

/** `DATE_ONLY.fullmatch` — a line that is *only* a date. */
export const DATE_ONLY = new RegExp(
  `^(?:\\d{1,2}\\s+(?:${MONTH_ALTERNATION})(?:\\s+\\d{4})?` +
    `|(?:${MONTH_ALTERNATION})\\s+\\d{1,2}(?:,?\\s+\\d{4})?` +
    `|\\d{4}[-/]\\d{1,2}[-/]\\d{1,2})$`
);

const ISO_DATE = /\d{4}[-/]\d{1,2}[-/]\d{1,2}/;
const UI_NOISE = /^[\d\s:;./-]+$/;
const NON_EVENT_PREFIX = /^(?:@|last seen|pinned message|آخرین بازدید)/;

/**
 * Every valid `H:MM` / `HH:MM` in `text`, formatted `HH:MM`, unique and sorted.
 * Mirrors `valid_clocks()` including its rejection of `12;34` and `1:2:3`.
 */
export function validClocks(text: string): string[] {
  const s = normalize(text);
  const re = /(\d{1,2}):(\d{2})/g;
  const found = new Set<string>();

  let match: RegExpExecArray | null;
  while ((match = re.exec(s)) !== null) {
    const before = match.index > 0 ? s[match.index - 1] : '';
    const after = s[match.index + match[0].length] ?? '';
    if (before !== '' && /[0-9A-Za-z:_\u0600-\u06FF]/.test(before)) continue;
    if (after !== '' && /[0-9A-Za-z:_\u0600-\u06FF]/.test(after)) continue;

    const hour = Number(match[1]);
    const minute = Number(match[2]);
    if (hour < 24 && minute < 60) {
      found.add(`${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`);
    }
  }

  return [...found].sort();
}

export interface TimeToken {
  token: string;
  start: number;
  end: number;
}

/** The token following `ساعت` or `at`, e.g. `07:45` or `F0:7`. */
export function timeToken(text: string): TimeToken | null {
  const s = normalize(text);
  const anchor = findWord(s, ['ساعت', 'at']);
  if (!anchor) return null;

  let index = anchor.index + anchor.word.length;
  if (!/\s/.test(s[index] ?? '')) return null;
  while (index < s.length && /\s/.test(s[index])) index++;

  const start = index;
  while (index < s.length && /[0-9A-Za-z:;]/.test(s[index])) index++;

  return index > start ? { token: s.slice(start, index), start, end: index } : null;
}

/**
 * True when a line names a clock after `ساعت`/`at` but the clock is unreadable
 * — the OCR retry trigger from V4.
 */
export function isSuspicious(text: string): boolean {
  const found = timeToken(text);
  if (!found) return false;
  return (found.token.includes(':') || found.token.includes(';')) && validClocks(found.token).length === 0;
}

/** Lines that are pure UI furniture and must never become events. */
export function isUiNoise(text: string): boolean {
  const s = normalize(text);
  return UI_NOISE.test(s) && !ISO_DATE.test(s);
}

export function isNonEventPrefix(text: string): boolean {
  return NON_EVENT_PREFIX.test(normalize(text));
}

export interface Separator {
  date: string;
  raw: string;
  box: Box;
}

/**
 * Repeated, aligned, short standalone dates in a left/central UI column are
 * chat date separators. Isolated bare dates stay ordinary candidates.
 *
 * Mirrors `classify()` from `ai_analyse.py`.
 */
export function classifySeparators(
  rows: OcrRow[],
  width: number,
  reference: Date
): Map<number, Separator> {
  const possible: { index: number; x: number; y: number; date: string }[] = [];

  rows.forEach((row, index) => {
    const s = normalize(row.text);
    if (!DATE_ONLY.test(s)) return;

    const { x0, x1, y0 } = row.box;
    if (x1 - x0 >= width * 0.32) return;
    if ((x0 + x1) / 2 >= width * 0.65) return;

    const resolved = resolve(s, reference, 'jalali', 5);
    if (resolved.date && resolved.status !== 'invalid') {
      possible.push({ index, x: (x0 + x1) / 2, y: y0, date: resolved.date });
    }
  });

  const separators = new Map<number, Separator>();

  for (const candidate of possible) {
    const corroborated = possible.some(
      (other) =>
        other.index !== candidate.index &&
        Math.abs(candidate.x - other.x) < width * 0.045 &&
        Math.abs(candidate.y - other.y) > 10 &&
        other.date !== candidate.date
    );

    if (corroborated) {
      separators.set(candidate.index, {
        date: candidate.date,
        raw: rows[candidate.index].text,
        box: rows[candidate.index].box,
      });
    }
  }

  return separators;
}
