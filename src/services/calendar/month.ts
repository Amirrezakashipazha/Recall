import { faDigits, formatMonthDay, formatWeekday } from '@/localization/datetime';
import type { Language } from '@/localization/languages';
import {
  civilToDays,
  daysToIso,
  jalaliToGregorian,
  pyMod,
  weekday,
} from '@/services/datevision/calendar';
import { MONTHS as JALALI_MONTHS, parts } from '@/services/datevision/resolver';

/**
 * The month grid, in whichever calendar the reader uses.
 *
 * English reads Gregorian months starting on Monday, Farsi reads Jalali months
 * starting on Saturday. Everything here speaks in epoch days — the same
 * timezone-free integer `services/datevision` uses — so one grid model serves
 * both and no date arithmetic ever drifts across a DST boundary.
 */

/** Jalali years outside this range have no conversion table. */
const JALALI_YEARS: [number, number] = [1300, 1499];

/** Monday is 0 in `weekday()`, so Saturday is 5. */
const WEEK_START: Record<Language, number> = { en: 0, fa: 5 };

/** Weekday initials in grid order, Farsi written out because no locale gives them. */
const FA_WEEKDAYS = ['ش', 'ی', 'د', 'س', 'چ', 'پ', 'ج'];

/** A year and a month (1-12) in the reader's own calendar. */
export interface YearMonth {
  year: number;
  month: number;
}

export interface MonthCell {
  /** Epoch days — the identity of the cell, whatever calendar names it. */
  epochDay: number;
  /** ISO Gregorian date, the key events are stored under. */
  iso: string;
  /** Day of the month in the reader's calendar. */
  date: number;
  /** `false` for the leading and trailing days borrowed from the neighbours. */
  inMonth: boolean;
}

export interface MonthModel extends YearMonth {
  /** Weeks of seven, five or six of them depending on how the month falls. */
  weeks: MonthCell[][];
}

const calendarOf = (language: Language) => (language === 'fa' ? 'jalali' : 'gregorian');

/** Epoch day of local midnight today. */
export function todayEpochDay(): number {
  const now = new Date();
  return civilToDays(now.getFullYear(), now.getMonth() + 1, now.getDate());
}

/** Which month of the reader's calendar an epoch day falls in. */
export function monthOf(epochDay: number, language: Language): YearMonth {
  const [year, month] = parts(epochDay, calendarOf(language));
  return { year, month };
}

function firstDayOf({ year, month }: YearMonth, language: Language): number {
  if (language !== 'fa') return civilToDays(year, month, 1);
  const clamped = Math.min(Math.max(year, JALALI_YEARS[0]), JALALI_YEARS[1]);
  return jalaliToGregorian(clamped, month, 1);
}

function step({ year, month }: YearMonth, delta: number): YearMonth {
  const index = year * 12 + (month - 1) + delta;
  return { year: Math.floor(index / 12), month: pyMod(index, 12) + 1 };
}

/**
 * The epoch day that anchors the month `delta` months away.
 *
 * Screens hold an epoch day rather than a year and month, so switching language
 * keeps the reader looking at the same stretch of time instead of at a Jalali
 * month number read as a Gregorian one.
 */
export function shiftMonth(epochDay: number, delta: number, language: Language): number {
  return firstDayOf(step(monthOf(epochDay, language), delta), language);
}

/** Lays out the weeks of the month `epochDay` falls in. */
export function buildMonth(epochDay: number, language: Language): MonthModel {
  const { year, month } = monthOf(epochDay, language);
  const first = firstDayOf({ year, month }, language);
  const length = firstDayOf(step({ year, month }, 1), language) - first;
  const lead = pyMod(weekday(first) - WEEK_START[language], 7);

  const weeks: MonthCell[][] = [];
  const rows = Math.ceil((lead + length) / 7);

  for (let row = 0; row < rows; row += 1) {
    const week: MonthCell[] = [];
    for (let column = 0; column < 7; column += 1) {
      const offset = row * 7 + column - lead;
      const day = first + offset;
      week.push({
        epochDay: day,
        iso: daysToIso(day),
        date: parts(day, calendarOf(language))[2],
        inMonth: offset >= 0 && offset < length,
      });
    }
    weeks.push(week);
  }

  return { year, month, weeks };
}

/** "January", or "January 2027" once the year is no longer the current one. */
export function monthLabel(epochDay: number, language: Language): string {
  const { year, month } = monthOf(epochDay, language);
  const thisYear = monthOf(todayEpochDay(), language).year;

  if (language !== 'fa') {
    const name = new Date(2000, month - 1, 1).toLocaleDateString(undefined, { month: 'long' });
    return year === thisYear ? name : `${name} ${year}`;
  }

  const name = JALALI_MONTHS[month - 1];
  return year === thisYear ? name : `${name} ${faDigits(year)}`;
}

/** Column headings, in grid order: "M T W T F S S", or "ش ی د س چ پ ج". */
export function weekdayLabels(language: Language): string[] {
  if (language === 'fa') return FA_WEEKDAYS;
  // 2024-01-01 was a Monday, which is where the English week starts.
  return Array.from({ length: 7 }, (_, index) =>
    new Date(2024, 0, 1 + index).toLocaleDateString(undefined, { weekday: 'narrow' })
  );
}

/** Day of the month, in the reader's digits. */
export function dayNumber(cell: MonthCell, language: Language): string {
  return language === 'fa' ? faDigits(cell.date) : String(cell.date);
}

/** Local midnight of an ISO day, which is what every date formatter wants. */
export function dateOfIso(iso: string): Date {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d);
}

/** "Monday, July 23" — the heading over a day's own events. */
export function dayLabel(iso: string, language: Language): string {
  const date = dateOfIso(iso);
  const separator = language === 'fa' ? '، ' : ', ';
  return `${formatWeekday(date, language)}${separator}${formatMonthDay(date, language)}`;
}
