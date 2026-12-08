/**
 * Port of datevision_v2/resolver.py — rule-based date/time resolver.
 *
 * Takes one line of OCR text plus a reference day and produces a structured
 * date/time resolution entirely offline, supporting Jalali (Persian) and
 * Gregorian calendars.
 *
 * The port keeps the Python behaviour exactly, including its issue strings and
 * status ladder, because the on-device analyser and the original Docker
 * pipeline are compared against the same expected JSON.
 */

import {
  addDays,
  DAYS,
  localDateToUtc,
  make,
  parts,
  weekdayIndex,
} from './calendar';
import {
  EN_MONTHS,
  escapeRegExp,
  findWord,
  MONTHS,
  NON_WORD_CLASS,
  normalize,
  NUMBER_WORDS,
  NUMBERS,
  WEEKDAYS,
} from './text';

export { normalize } from './text';

export type Calendar = 'jalali' | 'gregorian';

export interface ResolveResult {
  year: number | null;
  month: number | null;
  day: number | null;
  week_start_date: string | null;
  time: string | null;
  day_of_week: string | null;
  calendar: Calendar | null;
  date: string | null;
  raw_text: string;
  status: 'not_found' | 'partial' | 'complete' | 'ambiguous' | 'invalid';
  inferred_fields: string[];
  issues: string[];
  hour: number | null;
  minute: number | null;
  time_candidates: string[] | null;
}

/** Python-style modulo: the result is always in `[0, n)`. */
function pmod(a: number, n: number): number {
  return ((a % n) + n) % n;
}

function iso(dt: Date): string {
  return dt.toISOString().slice(0, 10);
}

/** `(?<!\w)(\d{1,2}):(\d{2})(?!\d)`, without a lookbehind assertion. */
function clockMatch(s: string): { hour: number; minute: number } | null {
  const re = /(\d{1,2}):(\d{2})(?!\d)/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(s)) !== null) {
    const before = match.index > 0 ? s[match.index - 1] : '';
    if (before !== '' && /[0-9A-Za-z_\u0600-\u06FF]/.test(before)) continue;
    return { hour: Number(match[1]), minute: Number(match[2]) };
  }
  return null;
}

const HOUR_WORDS = NUMBER_WORDS.map(escapeRegExp).join('|');

/** `\b(?:ساعت|at)\s*(\d{1,2}|number)(?!\w)` with Unicode boundaries. */
function hourMatch(s: string): string | null {
  const re = new RegExp(
    `(?:^|${NON_WORD_CLASS})(?:ساعت|at)\\s*(\\d{1,2}|${HOUR_WORDS})(?=$|${NON_WORD_CLASS})`
  );
  const match = re.exec(s);
  return match ? match[1] : null;
}

/** `\b(\d{1,2}|number)\s*<period>` — "11 صبح", "8 am". */
function hourBeforePeriod(s: string, period: string): string | null {
  const re = new RegExp(
    `(?:^|${NON_WORD_CLASS})(\\d{1,2}|${HOUR_WORDS})\\s*${escapeRegExp(period)}`
  );
  const match = re.exec(s);
  return match ? match[1] : null;
}

const PERIODS = ['صبح', 'عصر', 'شب', 'بعد از ظهر', 'ظهر', 'am', 'pm', 'morning', 'evening', 'afternoon'];

const AFTERNOON = ['عصر', 'شب', 'بعد از ظهر', 'pm', 'evening', 'afternoon', 'ظهر'];
const MORNING = ['صبح', 'am', 'morning'];

const RELATIVE_WORDS: [number, string[]][] = [
  [2, ['پس فردا', 'day after tomorrow']],
  [-1, ['دیروز', 'yesterday']],
  [1, ['فردا', 'tomorrow']],
  [0, ['امروز', 'today']],
];

const WEEK_WORDS: [number, string[]][] = [
  [-1, ['هفته قبل', 'هفته گذشته', 'last week']],
  [1, ['هفته بعد', 'هفته آینده', 'next week']],
  [0, ['این هفته', 'this week']],
];

const YEAR_WORDS: [number, string[]][] = [
  [-1, ['پارسال', 'سال قبل', 'last year']],
  [1, ['سال بعد', 'سال آینده', 'next year']],
  [0, ['امسال', 'this year']],
];

const MONTH_WORDS: [number, string[]][] = [
  [-1, ['ماه قبل', 'ماه گذشته', 'last month']],
  [1, ['ماه بعد', 'ماه آینده', 'next month']],
  [0, ['این ماه', 'this month']],
];

function findOffset(s: string, table: [number, string[]][]): number | null {
  for (const [offset, words] of table) {
    if (findWord(s, words)) return offset;
  }
  return null;
}

export function resolve(
  text: string,
  reference: Date | null = null,
  calendar: Calendar = 'jalali',
  weekStart = 5
): ResolveResult {
  if (calendar !== 'jalali' && calendar !== 'gregorian') throw new Error('invalid settings');
  if (!Number.isInteger(weekStart) || weekStart < 0 || weekStart > 6) throw new Error('invalid settings');

  const ref = localDateToUtc(reference ?? new Date());
  let cal: Calendar = calendar;

  const issues: string[] = [];
  const inferred: string[] = [];
  const explicit: { year?: number; month?: number; day?: number; weekday?: number } = {};

  const result: ResolveResult = {
    year: null,
    month: null,
    day: null,
    week_start_date: null,
    time: null,
    day_of_week: null,
    calendar: null,
    date: null,
    raw_text: text,
    status: 'not_found',
    inferred_fields: inferred,
    issues,
    hour: null,
    minute: null,
    time_candidates: null,
  };

  const s = normalize(text);

  // Standalone UI timestamps, contact IDs and status bars are not events.
  if (/^[\d\s:;./-]+$/.test(s) && !/\d{4}[-/]\d{1,2}[-/]\d{1,2}/.test(s)) return result;
  if (/^(last seen|pinned message|آخرین بازدید)/.test(s)) return result;

  let weekday: number | null = null;
  const wd = findWord(s, [...WEEKDAYS, ...DAYS.map((day) => day.toLowerCase())]);
  if (wd) {
    const persianIndex = WEEKDAYS.indexOf(wd.word);
    weekday = persianIndex >= 0 ? persianIndex : DAYS.findIndex((day) => day.toLowerCase() === wd.word);
    explicit.weekday = weekday;
  }

  const relative = findOffset(s, RELATIVE_WORDS);
  let week = findOffset(s, WEEK_WORDS);

  if (week === null && wd) {
    if (new RegExp(`(?:^|${NON_WORD_CLASS})next\\s+${escapeRegExp(wd.word)}`).test(s)) week = 1;
    else if (new RegExp(`(?:^|${NON_WORD_CLASS})last\\s+${escapeRegExp(wd.word)}`).test(s)) week = -1;
  }

  const yearoff = findOffset(s, YEAR_WORDS);
  const monthoff = findOffset(s, MONTH_WORDS);

  const isoDate = /\b(\d{4})[-/](\d{1,2})[-/](\d{1,2})\b/.exec(s);
  if (isoDate) {
    const y = Number(isoDate[1]);
    cal = y >= 1300 && y <= 1499 ? 'jalali' : 'gregorian';
    explicit.year = y;
    explicit.month = Number(isoDate[2]);
    explicit.day = Number(isoDate[3]);
  } else {
    const mn = findWord(s, [...MONTHS, ...EN_MONTHS]);
    if (mn) {
      cal = MONTHS.includes(mn.word) ? 'jalali' : 'gregorian';
      const months = cal === 'jalali' ? MONTHS : EN_MONTHS;
      explicit.month = months.indexOf(mn.word) + 1;

      const before = /\b(\d{1,2})\s*$/.exec(s.slice(0, mn.index));
      const after = /^\s*(\d{1,2})\b/.exec(s.slice(mn.index + mn.word.length));
      const year = /\b(\d{4})\b/.exec(s);
      const day = before ?? after;
      if (day) explicit.day = Number(day[1]);
      if (year) explicit.year = Number(year[1]);
    } else {
      const year = new RegExp(`(?:^|${NON_WORD_CLASS})(?:سال|year)\\s*(\\d{4})(?!\\d)`).exec(s);
      const day = new RegExp(`(?:^|${NON_WORD_CLASS})(?:روز|day)\\s*(\\d{1,2})(?=$|${NON_WORD_CLASS})`).exec(s);
      const month = new RegExp(`(?:^|${NON_WORD_CLASS})(?:ماه|month)\\s*(\\d{1,2})(?=$|${NON_WORD_CLASS})`).exec(s);
      if (year) explicit.year = Number(year[1]);
      if (day) explicit.day = Number(day[1]);
      if (month) explicit.month = Number(month[1]);
    }
  }

  // Clock expressions need context or an explicit period.
  const period = findWord(s, PERIODS);
  const clock = clockMatch(s);
  let hourWord = hourMatch(s);
  if (!hourWord && period) hourWord = hourBeforePeriod(s, period.word);

  let hour: number | null = null;
  let minute = 0;

  if (clock) {
    hour = clock.hour;
    minute = clock.minute;
  } else if (hourWord) {
    hour = /^\d+$/.test(hourWord) ? Number(hourWord) : NUMBERS[hourWord];
  } else if (period && period.word === 'ظهر') {
    hour = 12;
  }

  if (hour !== null) {
    if (period) {
      const p = period.word;
      if (AFTERNOON.includes(p) && hour >= 1 && hour <= 11) {
        hour += 12;
      } else if (MORNING.includes(p) && hour === 12) {
        hour = 0;
      }
    } else if (hour >= 1 && hour <= 12) {
      issues.push('AM/PM unspecified');
      result.hour = hour;
      result.minute = minute;
      hour = null;
    }

    if (hour !== null) {
      if (hour >= 0 && hour < 24 && minute >= 0 && minute < 60) {
        result.time = `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
      } else {
        issues.push('invalid time');
      }
    }
  }

  const evidence =
    Object.keys(explicit).length > 0 ||
    relative !== null ||
    week !== null ||
    yearoff !== null ||
    monthoff !== null ||
    hourWord !== null ||
    clock !== null ||
    period !== null;

  if (!evidence) return result;

  try {
    const current = parts(ref, cal);
    let y = current.year;
    let m = current.month;
    let d = current.day;

    if (yearoff !== null) y += yearoff;
    if (monthoff !== null) {
      const shift = m - 1 + monthoff;
      y += Math.floor(shift / 12);
      m = pmod(shift, 12) + 1;
    }

    y = explicit.year ?? y;
    m = explicit.month ?? m;
    d = explicit.day ?? d;

    let dt: Date;
    if (relative !== null) {
      dt = addDays(ref, relative);
      if (
        explicit.year !== undefined ||
        explicit.month !== undefined ||
        explicit.day !== undefined ||
        (yearoff ?? 0) !== 0 ||
        (monthoff ?? 0) !== 0 ||
        (week ?? 0) !== 0
      ) {
        issues.push('conflicting relative and calendar fields');
      }
    } else if (weekday !== null || week !== null) {
      if (
        explicit.year !== undefined ||
        explicit.month !== undefined ||
        explicit.day !== undefined ||
        yearoff !== null ||
        monthoff !== null
      ) {
        dt = make(y, m, d, cal);
        if (weekday !== null && weekdayIndex(dt) !== weekday) {
          issues.push('weekday conflicts with date');
        }
        if (week !== null) {
          issues.push('explicit calendar date and relative week require review');
        }
      } else {
        const start = addDays(ref, -pmod(weekdayIndex(ref) - weekStart, 7) + (week ?? 0) * 7);
        dt = addDays(start, pmod((weekday ?? weekdayIndex(ref)) - weekStart, 7));
      }
    } else {
      dt = make(y, m, d, cal);
    }

    if (weekday !== null && weekdayIndex(dt) !== weekday) {
      issues.push('weekday conflict');
    }

    const resolved = parts(dt, cal);
    if (explicit.year === undefined) inferred.push('year');
    if (explicit.month === undefined) inferred.push('month');
    if (explicit.day === undefined) inferred.push('day');
    if (week === null) inferred.push('week');

    result.year = resolved.year;
    result.month = resolved.month;
    result.day = resolved.day;
    result.calendar = cal;
    result.date = iso(dt);
    result.day_of_week = DAYS[weekdayIndex(dt)];
    result.week_start_date = iso(addDays(dt, -pmod(weekdayIndex(dt) - weekStart, 7)));
    result.inferred_fields = inferred;
    result.status = issues.length > 0 ? 'ambiguous' : result.time ? 'complete' : 'partial';
  } catch {
    result.status = 'invalid';
    issues.push('invalid calendar date');
  }

  return result;
}
