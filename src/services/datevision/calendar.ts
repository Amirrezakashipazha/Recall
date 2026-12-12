/**
 * Port of datevision_v2/calendar.py.
 *
 * Gregorian dates are represented as integer epoch days (days since 1970-01-01)
 * so arithmetic has no timezone or DST effects, matching Python's `date`.
 */

export const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'] as const;

/** Persian and Arabic-Indic digits to ASCII. */
export const DIGITS: Record<string, string> = {};
'۰۱۲۳۴۵۶۷۸۹'.split('').forEach((c, i) => (DIGITS[c] = String(i)));
'٠١٢٣٤٥٦٧٨٩'.split('').forEach((c, i) => (DIGITS[c] = String(i)));

const BREAKS = [-61, 9, 38, 199, 426, 686, 756, 818, 1111, 1181, 1210, 1635, 2060, 2097, 2192, 2262, 2324, 2394, 2456, 3178];

const trunc = (a: number, b: number) => Math.trunc(a / b);
const mod = (a: number, b: number) => a - trunc(a, b) * b;
/** Python-style modulo: result has the sign of the divisor. */
export const pyMod = (a: number, b: number) => ((a % b) + b) % b;

/** Howard Hinnant's days_from_civil; `d` may overflow the month (linear). */
export function civilToDays(y: number, m: number, d: number): number {
  const yy = m <= 2 ? y - 1 : y;
  const era = Math.floor(yy / 400);
  const yoe = yy - era * 400;
  const doy = Math.floor((153 * (m > 2 ? m - 3 : m + 9) + 2) / 5) + d - 1;
  const doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy;
  return era * 146097 + doe - 719468;
}

export function daysToCivil(z0: number): { y: number; m: number; d: number } {
  const z = z0 + 719468;
  const era = Math.floor(z / 146097);
  const doe = z - era * 146097;
  const yoe = Math.floor((doe - Math.floor(doe / 1460) + Math.floor(doe / 36524) - Math.floor(doe / 146096)) / 365);
  const y = yoe + era * 400;
  const doy = doe - (365 * yoe + Math.floor(yoe / 4) - Math.floor(yoe / 100));
  const mp = Math.floor((5 * doy + 2) / 153);
  const d = doy - Math.floor((153 * mp + 2) / 5) + 1;
  const m = mp < 10 ? mp + 3 : mp - 9;
  return { y: m <= 2 ? y + 1 : y, m, d };
}

/** Python weekday(): Monday = 0 … Sunday = 6. 1970-01-01 was a Thursday (3). */
export const weekday = (days: number) => pyMod(days + 3, 7);

export const isoToDays = (iso: string): number => {
  const [y, m, d] = iso.split('-').map(Number);
  return civilToDays(y, m, d);
};

export const daysToIso = (days: number): string => {
  const { y, m, d } = daysToCivil(days);
  return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
};

/** Gregorian civil date with Python `date()` validation. Throws on invalid input. */
export function gregorianToDays(y: number, m: number, d: number): number {
  if (!Number.isInteger(y) || y < 1 || y > 9999 || !Number.isInteger(m) || m < 1 || m > 12) {
    throw new RangeError('invalid gregorian date');
  }
  const leap = (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
  const dim = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][m - 1];
  if (!Number.isInteger(d) || d < 1 || d > dim) throw new RangeError('invalid gregorian day');
  return civilToDays(y, m, d);
}

/** Jalali (Persian) year start, as Gregorian epoch days. */
function jalaliStart(jy: number): number {
  const gy = jy + 621;
  let leapj = -14;
  let jp = BREAKS[0];
  let jump = 0;
  for (const jm of BREAKS.slice(1)) {
    jump = jm - jp;
    if (jy < jm) break;
    leapj += trunc(jump, 33) * 8 + trunc(mod(jump, 33), 4);
    jp = jm;
  }
  const n = jy - jp;
  leapj += trunc(n, 33) * 8 + trunc(mod(n, 33) + 3, 4);
  if (mod(jump, 33) === 4 && jump - n === 4) leapj += 1;
  const leapg = trunc(gy, 4) - trunc((trunc(gy, 100) + 1) * 3, 4) - 150;
  return civilToDays(gy, 3, 20 + leapj - leapg);
}

/** Port of jalali_to_gregorian: Jalali (1300–1499) to epoch days. Throws if invalid. */
export function jalaliToGregorian(y: number, m: number, d: number): number {
  if (!(y >= 1300 && y <= 1499) || !(m >= 1 && m <= 12) || d < 1) {
    throw new RangeError('unsupported Jalali date');
  }
  const s = jalaliStart(y);
  const end = jalaliStart(y + 1);
  const limit = m <= 6 ? 31 : m <= 11 ? 30 : end - s - 336;
  if (d > limit) throw new RangeError('invalid Jalali day');
  const monthOffset = m <= 7 ? (m - 1) * 31 : 186 + (m - 7) * 30;
  return s + monthOffset + (d - 1);
}
