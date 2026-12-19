/**
 * Port of datevision_v2/resolver.py — the rule engine that decides the final
 * date and time. The Python `\w` / `\b` are Unicode-aware; JavaScript's are
 * ASCII-only, so every word boundary here is written as an explicit Unicode
 * lookaround over letters, numbers and underscore.
 */
import {
  DAYS,
  DIGITS,
  daysToIso,
  gregorianToDays,
  isoToDays,
  jalaliToGregorian,
  daysToCivil,
  pyMod,
  weekday,
} from './calendar';

export const WEEKDAYS = ['دوشنبه', 'سه شنبه', 'چهارشنبه', 'پنجشنبه', 'جمعه', 'شنبه', 'یکشنبه'];
export const MONTHS = ['فروردین', 'اردیبهشت', 'خرداد', 'تیر', 'مرداد', 'شهریور', 'مهر', 'آبان', 'آذر', 'دی', 'بهمن', 'اسفند'];
export const EN_MONTHS = 'january february march april may june july august september october november december'.split(' ');

/** Insertion order matters: the regex alternation tries these in this order, as Python does. */
export const NUMBERS: Record<string, number> = {};
'یک دو سه چهار پنج شش هفت هشت نه ده یازده دوازده'.split(' ').forEach((w, i) => (NUMBERS[w] = i + 1));
'one two three four five six seven eight nine ten eleven twelve'.split(' ').forEach((w, i) => (NUMBERS[w] = i + 1));

/** Python `\w` under Unicode: letters, numbers, underscore. */
const W = '[\\p{L}\\p{N}_]';
const NOT_W_BEFORE = `(?<!${W})`;
const NOT_W_AFTER = `(?!${W})`;

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');

function re(pattern: string): RegExp {
  return new RegExp(pattern, 'u');
}

/** Python `re.search(r'\b' + ...)`-style whole-word match over a list of phrases. */
export function matchWord(s: string, words: string[]): RegExpExecArray | null {
  const alternatives = [...words]
    .sort((a, b) => b.length - a.length)
    .map(escapeRe)
    .join('|');
  return re(`${NOT_W_BEFORE}(?:${alternatives})${NOT_W_AFTER}`).exec(s);
}

const DAYS_LOWER = DAYS.map((d) => d.toLowerCase());

/** Python str.translate(DIGITS) — Persian and Arabic digits to ASCII. */
export function translateDigits(s: string): string {
  return s.replace(/[۰-۹٠-٩]/g, (c) => DIGITS[c]);
}

/** Port of normalize(): canonical Persian/English text used by every rule. */
export function normalize(input: string): string {
  let s = translateDigits(input).replace(/ي/g, 'ی').replace(/ك/g, 'ک').replace(/\u200c/g, ' ');
  s = s.toLowerCase().replace(/[\u200e\u200f\u061c\u202a-\u202e]/g, '');
  s = s.replace(
    re(`${NOT_W_BEFORE}(سه|یک|دو|چهار|پنج)\\s+شنبه${NOT_W_AFTER}`),
    (_m, g1: string) => (g1 === 'سه' ? 'سه شنبه' : `${g1}شنبه`)
  );
  s = s.split('سهشنبه').join('سه شنبه');
  return s.trim().split(/\s+/).join(' ');
}

export interface ResolveResult {
  year: number | null;
  month: number | null;
  day: number | null;
  week_start_date: string | null;
  time: string | null;
  day_of_week: string | null;
  calendar: string | null;
  date: string | null;
  raw_text: string;
  status: string;
  inferred_fields: string[];
  issues: string[];
  hour?: number;
  minute?: number;
  time_candidates?: string[];
  [extra: string]: unknown;
}

/** Python parts(dt, cal): calendar year, month, day of an epoch-day value. */
export function parts(dt: number, calendar: string): [number, number, number] {
  if (calendar === 'gregorian') {
    const c = daysToCivil(dt);
    return [c.y, c.m, c.d];
  }
  let y = daysToCivil(dt).y - 621;
  if (dt < jalaliToGregorian(y, 1, 1)) y -= 1;
  const n = dt - jalaliToGregorian(y, 1, 1);
  return n < 186
    ? [y, Math.floor(n / 31) + 1, (n % 31) + 1]
    : [y, Math.floor((n - 186) / 30) + 7, ((n - 186) % 30) + 1];
}

function make(y: number, m: number, d: number, calendar: string): number {
  return calendar === 'gregorian' ? gregorianToDays(y, m, d) : jalaliToGregorian(y, m, d);
}

/**
 * Port of resolve(). `reference` is an ISO date (YYYY-MM-DD). Same rule order
 * and same issue strings as the Python, so results can be compared directly.
 */
export function resolve(
  text: string,
  referenceIso: string,
  calendarIn: 'jalali' | 'gregorian' = 'jalali',
  weekStart = 5
): ResolveResult {
  let calendar: string = calendarIn;
  const reference = isoToDays(referenceIso);
  const s = normalize(text);
  const issues: string[] = [];
  const explicit: Record<string, number> = {};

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
    inferred_fields: [],
    issues,
  };

  // Standalone UI timestamps, contact IDs and status bars are not events.
  if (re(`^[\\d\\s:;./-]+$`).test(s) && !re('\\d{4}[-/]\\d{1,2}[-/]\\d{1,2}').test(s)) return result;
  if (re('^(last seen|pinned message|آخرین بازدید)').test(s)) return result;

  const wd = matchWord(s, [...WEEKDAYS, ...DAYS_LOWER]);
  let weekdayIdx: number | null = null;
  if (wd) {
    weekdayIdx = WEEKDAYS.includes(wd[0]) ? WEEKDAYS.indexOf(wd[0]) : DAYS_LOWER.indexOf(wd[0]);
    explicit.weekday = weekdayIdx;
  }

  let relative: number | null = null;
  for (const [offset, words] of [
    [2, ['پس فردا', 'day after tomorrow']],
    [-1, ['دیروز', 'yesterday']],
    [1, ['فردا', 'tomorrow']],
    [0, ['امروز', 'today']],
  ] as [number, string[]][]) {
    if (matchWord(s, words)) {
      relative = offset;
      break;
    }
  }

  let week: number | null = null;
  for (const [off, words] of [
    [-1, ['هفته قبل', 'هفته گذشته', 'last week']],
    [1, ['هفته بعد', 'هفته آینده', 'next week']],
    [0, ['این هفته', 'this week']],
  ] as [number, string[]][]) {
    if (matchWord(s, words)) {
      week = off;
      break;
    }
  }
  if (week === null && wd) {
    if (re(`${NOT_W_BEFORE}next\\s+${escapeRe(wd[0])}`).test(s)) week = 1;
    else if (re(`${NOT_W_BEFORE}last\\s+${escapeRe(wd[0])}`).test(s)) week = -1;
  }

  let yearoff: number | null = null;
  for (const [off, words] of [
    [-1, ['پارسال', 'سال قبل', 'last year']],
    [1, ['سال بعد', 'سال آینده', 'next year']],
    [0, ['امسال', 'this year']],
  ] as [number, string[]][]) {
    if (matchWord(s, words)) {
      yearoff = off;
      break;
    }
  }
  let monthoff: number | null = null;
  for (const [off, words] of [
    [-1, ['ماه قبل', 'ماه گذشته', 'last month']],
    [1, ['ماه بعد', 'ماه آینده', 'next month']],
    [0, ['این ماه', 'this month']],
  ] as [number, string[]][]) {
    if (matchWord(s, words)) {
      monthoff = off;
      break;
    }
  }

  const nm = re(`${NOT_W_BEFORE}(\\d{4})[-/](\\d{1,2})[-/](\\d{1,2})${NOT_W_AFTER}`).exec(s);
  if (nm) {
    const y = Number(nm[1]);
    const m = Number(nm[2]);
    const d = Number(nm[3]);
    calendar = y >= 1300 && y <= 1499 ? 'jalali' : 'gregorian';
    Object.assign(explicit, { year: y, month: m, day: d });
  } else {
    const mn = matchWord(s, [...MONTHS, ...EN_MONTHS]);
    if (mn) {
      calendar = MONTHS.includes(mn[0]) ? 'jalali' : 'gregorian';
      const list = calendar === 'jalali' ? MONTHS : EN_MONTHS;
      explicit.month = list.indexOf(mn[0]) + 1;
      const before = re(`${NOT_W_BEFORE}(\\d{1,2})\\s*$`).exec(s.slice(0, mn.index));
      const after = re(`^\\s*(\\d{1,2})${NOT_W_AFTER}`).exec(s.slice(mn.index + mn[0].length));
      const yr = re(`${NOT_W_BEFORE}(\\d{4})${NOT_W_AFTER}`).exec(s);
      const dayMatch = before ?? after;
      if (dayMatch) explicit.day = Number(dayMatch[1]);
      if (yr) explicit.year = Number(yr[1]);
    } else {
      const yr = re(`${NOT_W_BEFORE}(?:سال|year)\\s*(\\d{4})${NOT_W_AFTER}`).exec(s);
      const day = re(`${NOT_W_BEFORE}(?:روز|day)\\s*(\\d{1,2})${NOT_W_AFTER}`).exec(s);
      const mon = re(`${NOT_W_BEFORE}(?:ماه|month)\\s*(\\d{1,2})${NOT_W_AFTER}`).exec(s);
      if (yr) explicit.year = Number(yr[1]);
      if (day) explicit.day = Number(day[1]);
      if (mon) explicit.month = Number(mon[1]);
    }
  }

  // Clock expressions need context or an explicit period.
  const period = matchWord(s, ['صبح', 'عصر', 'شب', 'بعد از ظهر', 'ظهر', 'am', 'pm', 'morning', 'evening', 'afternoon']);
  const clock = re(`${NOT_W_BEFORE}(\\d{1,2}):(\\d{2})(?!\\d)`).exec(s);
  const numberAlt = Object.keys(NUMBERS).join('|');
  let hourmatch: RegExpExecArray | null = re(`${NOT_W_BEFORE}(?:ساعت|at)\\s*(\\d{1,2}|${numberAlt})${NOT_W_AFTER}`).exec(s);
  if (!hourmatch && period) {
    hourmatch = re(`${NOT_W_BEFORE}(\\d{1,2}|${numberAlt})\\s*${escapeRe(period[0])}`).exec(s);
  }

  let hour: number | null = null;
  let minute = 0;
  if (clock) {
    hour = Number(clock[1]);
    minute = Number(clock[2]);
  } else if (hourmatch) {
    hour = /^\d+$/.test(hourmatch[1]) ? Number(hourmatch[1]) : NUMBERS[hourmatch[1]];
  } else if (period && period[0] === 'ظهر') {
    hour = 12;
  }

  if (hour !== null) {
    if (period) {
      if (['عصر', 'شب', 'بعد از ظهر', 'pm', 'evening', 'afternoon', 'ظهر'].includes(period[0]) && hour >= 1 && hour <= 11) {
        hour += 12;
      } else if (['صبح', 'am', 'morning'].includes(period[0]) && hour === 12) {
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
    hourmatch !== null ||
    clock !== null ||
    period !== null;
  if (!evidence) return result;

  try {
    let [y, m, d] = parts(reference, calendar);
    if (yearoff !== null) y += yearoff;
    if (monthoff !== null) {
      y = y + Math.floor((m - 1 + monthoff) / 12);
      m = pyMod(m - 1 + monthoff, 12) + 1;
    }
    y = 'year' in explicit ? explicit.year : y;
    m = 'month' in explicit ? explicit.month : m;
    d = 'day' in explicit ? explicit.day : d;

    const hasCalendarField = 'year' in explicit || 'month' in explicit || 'day' in explicit;
    let dt: number;
    if (relative !== null) {
      dt = reference + relative;
      if (
        hasCalendarField ||
        (yearoff !== null && yearoff !== 0) ||
        (monthoff !== null && monthoff !== 0) ||
        (week !== null && week !== 0)
      ) {
        issues.push('conflicting relative and calendar fields');
      }
    } else if (weekdayIdx !== null || week !== null) {
      if (hasCalendarField || yearoff !== null || monthoff !== null) {
        dt = make(y, m, d, calendar);
        if (weekdayIdx !== null && weekday(dt) !== weekdayIdx) issues.push('weekday conflicts with date');
        if (week !== null) issues.push('explicit calendar date and relative week require review');
      } else {
        const start = reference - pyMod(weekday(reference) - weekStart, 7) + (week ?? 0) * 7;
        dt = start + pyMod((weekdayIdx ?? weekday(reference)) - weekStart, 7);
      }
    } else {
      dt = make(y, m, d, calendar);
    }

    if (weekdayIdx !== null && weekday(dt) !== weekdayIdx) issues.push('weekday conflict');

    const [ry, rm, rd] = parts(dt, calendar);
    const inferred = ['year', 'month', 'day'].filter((k) => !(k in explicit));
    if (week === null) inferred.push('week');

    result.year = ry;
    result.month = rm;
    result.day = rd;
    result.calendar = calendar;
    result.date = daysToIso(dt);
    result.day_of_week = DAYS[weekday(dt)];
    result.week_start_date = daysToIso(dt - pyMod(weekday(dt) - weekStart, 7));
    result.inferred_fields = inferred;
    result.status = issues.length ? 'ambiguous' : result.time ? 'complete' : 'partial';
  } catch {
    result.status = 'invalid';
    result.issues = [...issues, 'invalid calendar date'];
  }
  return result;
}
