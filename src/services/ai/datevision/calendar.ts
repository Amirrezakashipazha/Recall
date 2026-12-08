/**
 * Port of datevision_v2/calendar.py — Jalali (Persian) <-> Gregorian conversion.
 *
 * Modern Iranian calendar conversion, arithmetic break-year algorithm
 * following the Borkowski/Jalaali approach. Supported range 1300–1499.
 *
 * Every Date this module produces is **UTC midnight of the calendar day**, so
 * the pipeline never drifts with the device timezone. `localDateToUtc()` is the
 * one place a wall-clock timestamp becomes such a day.
 */

export const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

function trunc(a: number, b: number): number {
  return Math.trunc(a / b);
}

function mod(a: number, b: number): number {
  return a - trunc(a, b) * b;
}

const BREAKS = [
  -61, 9, 38, 199, 426, 686, 756, 818, 1111, 1181, 1210, 1635, 2060, 2097, 2192, 2262, 2324, 2394, 2456, 3178,
];

function start(jy: number): Date {
  const gy = jy + 621;
  let leapj = -14;
  let jp = BREAKS[0];
  // Python keeps the jump of the break the year falls in — not the last break.
  let jump = BREAKS[1] - BREAKS[0];

  for (const jm of BREAKS.slice(1)) {
    jump = jm - jp;
    if (jy < jm) break;
    leapj += trunc(jump, 33) * 8 + trunc(mod(jump, 33), 4);
    jp = jm;
  }

  const n = jy - jp;
  leapj += trunc(n, 33) * 8 + trunc(mod(n, 33) + 3, 4);

  if (mod(jump, 33) === 4 && jump - n === 4) {
    leapj += 1;
  }

  const leapg = trunc(gy, 4) - trunc((trunc(gy, 100) + 1) * 3, 4) - 150;
  return new Date(Date.UTC(gy, 2, 20 + leapj - leapg));
}

/** Convert a Jalali date to a UTC-midnight Date. Supported range: 1300–1499. */
export function jalaliToGregorian(y: number, m: number, d: number): Date {
  if (y < 1300 || y > 1499 || m < 1 || m > 12 || d < 1) {
    throw new Error(`unsupported Jalali date: ${y}/${m}/${d}`);
  }

  const s = start(y);
  const end = start(y + 1);
  const limit = m <= 6 ? 31 : m <= 11 ? 30 : Math.round((end.getTime() - s.getTime()) / 86_400_000) - 336;
  if (d > limit) {
    throw new Error(`invalid Jalali day: ${String(d)} > ${String(limit)} for month ${String(m)}`);
  }

  const result = new Date(s.getTime());
  const monthOffset = m <= 7 ? (m - 1) * 31 : 186 + (m - 7) * 30;
  result.setUTCDate(result.getUTCDate() + monthOffset + (d - 1));
  return result;
}

/** Calendar parts for a UTC-midnight Date — mirrors `resolver.py` `parts()`. */
export function parts(dt: Date, cal: 'jalali' | 'gregorian'): { year: number; month: number; day: number } {
  if (cal === 'gregorian') {
    return { year: dt.getUTCFullYear(), month: dt.getUTCMonth() + 1, day: dt.getUTCDate() };
  }

  let y = dt.getUTCFullYear() - 621;
  if (dt.getTime() < jalaliToGregorian(y, 1, 1).getTime()) {
    y -= 1;
  }

  const startOfYear = jalaliToGregorian(y, 1, 1);
  const n = Math.round((dt.getTime() - startOfYear.getTime()) / 86_400_000);
  if (n < 186) {
    return { year: y, month: Math.floor(n / 31) + 1, day: (n % 31) + 1 };
  }
  return { year: y, month: Math.floor((n - 186) / 30) + 7, day: ((n - 186) % 30) + 1 };
}

/** Build a UTC-midnight Date from year/month/day in the given calendar. */
export function make(y: number, m: number, d: number, cal: 'jalali' | 'gregorian'): Date {
  if (cal === 'gregorian') {
    return new Date(Date.UTC(y, m - 1, d));
  }
  return jalaliToGregorian(y, m, d);
}

/**
 * The calendar day a wall-clock instant falls on, as UTC midnight.
 *
 * Python used `date.today()` (local). Taking the local Y/M/D and pinning it to
 * UTC gives the same day the user saw, without timezone arithmetic afterwards.
 */
export function localDateToUtc(instant: Date): Date {
  return new Date(Date.UTC(instant.getFullYear(), instant.getMonth(), instant.getDate()));
}

/**
 * Python's `date.weekday()` (Monday = 0 … Sunday = 6) for a UTC-midnight Date.
 * JavaScript's `getUTCDay()` is Sunday = 0, so the two conventions are mapped
 * here once instead of at every call site.
 */
export function weekdayIndex(dt: Date): number {
  return (dt.getUTCDay() + 6) % 7;
}

/** Adds whole days to a UTC-midnight Date. */
export function addDays(dt: Date, days: number): Date {
  return new Date(dt.getTime() + days * 86_400_000);
}
