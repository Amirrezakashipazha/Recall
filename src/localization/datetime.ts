import { civilToDays } from '@/services/datevision/calendar';
import { MONTHS as JALALI_MONTHS, parts } from '@/services/datevision/resolver';

import type { Language } from './languages';

/**
 * English shows Gregorian dates. Farsi shows the Persian (Jalali) calendar with
 * Persian digits. Stored dates are Gregorian either way.
 */
const PERSIAN_DIGITS = ['۰', '۱', '۲', '۳', '۴', '۵', '۶', '۷', '۸', '۹'];

export function faDigits(input: string | number): string {
  return String(input).replace(/[0-9]/g, (digit) => PERSIAN_DIGITS[Number(digit)]);
}

/** Renders a number in the script appropriate for the language. */
export function localizeNumber(value: number | string, language: Language): string {
  return language === 'fa' ? faDigits(value) : String(value);
}

const WEEKDAYS: Record<Language, string[]> = {
  en: ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'],
  fa: ['یکشنبه', 'دوشنبه', 'سه‌شنبه', 'چهارشنبه', 'پنجشنبه', 'جمعه', 'شنبه'],
};

/** The Persian calendar's year, month (1-12) and day of a local date. */
function jalali(date: Date): [number, number, number] {
  return parts(civilToDays(date.getFullYear(), date.getMonth() + 1, date.getDate()), 'jalali');
}

function pad2(value: number): string {
  return value < 10 ? `0${value}` : String(value);
}

/** "2:05 PM" in English (device-preferred format), "۱۴:۰۵" in Farsi. */
export function formatClock(date: Date, language: Language): string {
  if (language === 'en') {
    return date.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  }
  return `${faDigits(pad2(date.getHours()))}:${faDigits(pad2(date.getMinutes()))}`;
}

export function formatWeekday(date: Date, language: Language): string {
  if (language === 'en') {
    return date.toLocaleDateString(undefined, { weekday: 'long' });
  }
  return WEEKDAYS.fa[date.getDay()];
}

/** "July 23" in English, "۱ مرداد" in Farsi. */
export function formatMonthDay(date: Date, language: Language): string {
  if (language === 'en') {
    return date.toLocaleDateString(undefined, { month: 'long', day: 'numeric' });
  }
  const [, month, day] = jalali(date);
  return `${faDigits(day)} ${JALALI_MONTHS[month - 1]}`;
}

/** Full date and time, used on the screenshot detail screen. */
export function formatFullDateTime(date: Date, language: Language): string {
  if (language === 'en') return date.toLocaleString();
  const [year] = jalali(date);
  return `${formatMonthDay(date, language)} ${faDigits(year)} - ${formatClock(date, language)}`;
}

/** Titles that are just a found date, "2026-12-06 19:40", shown in the reader's calendar. */
export function localizeTitle(title: string, language: Language): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})(?: (\d{2}):(\d{2}))?$/.exec(title);
  if (language === 'en' || !match) return title;
  const [, y, mo, d, h, mi] = match;
  const date = new Date(Number(y), Number(mo) - 1, Number(d), Number(h ?? 0), Number(mi ?? 0));
  if (h !== undefined) return formatFullDateTime(date, language);
  return `${formatMonthDay(date, language)} ${faDigits(jalali(date)[0])}`;
}
