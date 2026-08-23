import type { Language } from './languages';

/**
 * Recall always displays the Gregorian calendar — switching to Persian
 * (Jalali) dates would be a bigger, separate decision than "translate the
 * UI". Farsi gets Gregorian month names in Persian and Persian digits, which
 * is how Farsi speakers commonly read Gregorian dates.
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

const MONTHS: Record<Language, string[]> = {
  en: [
    'January',
    'February',
    'March',
    'April',
    'May',
    'June',
    'July',
    'August',
    'September',
    'October',
    'November',
    'December',
  ],
  fa: [
    'ژانویه',
    'فوریه',
    'مارس',
    'آوریل',
    'مه',
    'ژوئن',
    'ژوئیه',
    'اوت',
    'سپتامبر',
    'اکتبر',
    'نوامبر',
    'دسامبر',
  ],
};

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

/** "July 23" in English, "۲۳ ژوئیه" in Farsi. */
export function formatMonthDay(date: Date, language: Language): string {
  if (language === 'en') {
    return date.toLocaleDateString(undefined, { month: 'long', day: 'numeric' });
  }
  return `${faDigits(date.getDate())} ${MONTHS.fa[date.getMonth()]}`;
}

/** Full date and time, used on the screenshot detail screen. */
export function formatFullDateTime(date: Date, language: Language): string {
  if (language === 'en') return date.toLocaleString();
  const day = faDigits(date.getDate());
  const month = MONTHS.fa[date.getMonth()];
  const year = faDigits(date.getFullYear());
  return `${day} ${month} ${year} - ${formatClock(date, language)}`;
}
