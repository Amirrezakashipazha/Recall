import { daysToIso, jalaliToGregorian } from '@/services/datevision/calendar';
import type { SuggestedAction } from '@/types';

/**
 * Jalali dates the model read, converted here rather than there.
 *
 * Gemini resolves a Persian date correctly — it reads "۱۵ ام" against the
 * capture month and lands on ۱۵ بهمن ۱۴۰۵ — and then gets the arithmetic of
 * turning that into a Gregorian date wrong, by days to weeks at a time. One
 * screenshot came back titled "۱۵ بهمن" with 2027-02-16 (۲۷ بهمن) in
 * `entities.dates`, so the calendar showed an event on a day no part of the
 * reading named.
 *
 * So the model is asked for the date on the calendar it was written on, and
 * `services/datevision/calendar` — the same conversion the rest of the app
 * uses, with a real leap-year table behind it — produces the Gregorian day.
 * The model's own Gregorian guess is only a fallback for the screenshots that
 * were written in Gregorian to begin with.
 */

/** "1405-11-15": a Jalali year, month and day. */
const JALALI_ISO = /^(\d{3,4})-(\d{1,2})-(\d{1,2})$/;

/**
 * The Gregorian day a Jalali "YYYY-MM-DD" falls on, or `undefined`.
 *
 * Anything that is not a Jalali date — a Gregorian year, a malformed string,
 * ۳۱ اسفند in a year that has thirty days — comes back undefined, so a model
 * that fills the field with the wrong thing cannot move a date.
 */
export function gregorianOfJalali(value: string): string | undefined {
  const match = JALALI_ISO.exec(value.trim());
  if (!match) return undefined;

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);

  try {
    return daysToIso(jalaliToGregorian(year, month, day));
  } catch {
    // Outside the conversion table, or a day the month does not have.
    return undefined;
  }
}

export interface ReconciledDates {
  /** `dates`, with every entry the model also gave a Jalali reading recomputed. */
  dates: string[];
  /** The same actions, with `dueAt` moved to the day its date was corrected to. */
  actions: SuggestedAction[];
}

/**
 * Replaces the model's Gregorian conversions with ones done here.
 *
 * `jalaliDates` runs parallel to `dates`, one entry each, empty where the
 * screenshot wrote a Gregorian date. Both arrays keep their positions at this
 * point — the empties are what makes the pairing work — and are compacted
 * afterwards.
 *
 * Returns the inputs untouched when there is no Jalali reading to apply, which
 * is every on-phone analysis: DateVision does its own conversion with this
 * same table and has nothing to correct.
 */
export function applyJalaliDates(
  dates: string[],
  jalaliDates: string[],
  actions: SuggestedAction[]
): ReconciledDates {
  const corrected = [...dates];
  /** Old Gregorian day to the one it should have been, for `dueAt` to follow. */
  const moved = new Map<string, string>();
  let applied = false;

  for (let index = 0; index < jalaliDates.length; index += 1) {
    const iso = gregorianOfJalali(jalaliDates[index]);
    if (!iso) continue;
    applied = true;

    const previous = corrected[index];
    if (previous && previous !== iso) moved.set(previous, iso);

    if (index < corrected.length) corrected[index] = iso;
    else corrected.push(iso);
  }

  if (!applied) return { dates, actions };

  const days = new Set(corrected.filter(Boolean));
  const only = corrected.filter(Boolean);

  const remapped = actions.map((action) => {
    if (!action.dueAt) return action;
    const day = action.dueAt.slice(0, 10);

    const destination =
      moved.get(day) ??
      // A calendar action pointing at a day the reading no longer contains is
      // the same mis-conversion seen from the other side: the model wrote
      // `dueAt` from its own arithmetic rather than from `entities.dates`.
      (action.type === 'calendar' && only.length === 1 && !days.has(day) ? only[0] : undefined);

    return destination ? { ...action, dueAt: `${destination}${action.dueAt.slice(10)}` } : action;
  });

  return { dates: corrected, actions: remapped };
}
