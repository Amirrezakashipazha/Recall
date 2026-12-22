import { faDigits } from '@/localization/datetime';
import { MONTHS as JALALI_MONTHS } from '@/services/datevision/resolver';
import type { Language } from '@/types';

import { SCREENSHOT_ANALYSIS_SCHEMA } from './analysisSchema';

/**
 * Gemini's `responseSchema` is OpenAPI 3.0, not JSON Schema: it rejects
 * `additionalProperties` outright. Everything else in
 * {@link SCREENSHOT_ANALYSIS_SCHEMA} carries over unchanged, so the online and
 * on-phone readings stay the same shape rather than drifting apart.
 */
function toGeminiSchema<T>(node: T): T {
  if (Array.isArray(node)) return node.map(toGeminiSchema) as T;
  if (!node || typeof node !== 'object') return node;

  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(node)) {
    if (key === 'additionalProperties') continue;
    out[key] = toGeminiSchema(value);
  }
  // Keeps the model's field order aligned with the schema, which measurably
  // helps it fill every required field on a long object.
  if (out.type === 'object' && out.properties) {
    out.propertyOrdering = Object.keys(out.properties as object);
  }
  return out as T;
}

export const GEMINI_ANALYSIS_SCHEMA = toGeminiSchema(SCREENSHOT_ANALYSIS_SCHEMA);

const LANGUAGE_NAMES: Record<Language, string> = {
  en: 'English',
  fa: 'Persian (فارسی)',
};

/**
 * Standing instructions for every screenshot, independent of which one it is.
 *
 * Written as a system instruction so the per-screenshot message stays short and
 * the whole thing caches well.
 */
export const SYSTEM_INSTRUCTION = `
You read a single screenshot taken on a phone, and your one job is to find
anything in it that has to go in a calendar.

Nearly every screenshot kept in this app is kept because of a WHEN: a meeting,
an appointment, a class, a flight, a delivery slot, a "let's go out on
Thursday". Finding that is the task. Everything else in the picture is
background.

Work in this order, and do not skip ahead:

STEP 1 — WHEN. Sweep the whole image for a date or a time before you read
anything else. Look inside message bubbles, captions, posters, tickets, forms
and headings. Anything counts: an explicit date, a relative day ("فردا",
"tomorrow", "آخر هفته"), a weekday, a clock time, a time of day. Put what you
find in "entities.dates" and "entities.times".

STEP 2 — WHERE and WHAT FOR, but only once step 1 is done. Find the place that
goes with that time, who it is with, and what the meeting is for.

STEP 3 — everything else, and only what is actually useful later.

How the answer is shaped:

- If step 1 found a date or a time, this screenshot IS that plan. "title",
  "summary", "category" and "likelyIntent" must all be about the plan — what
  happens, when, and where. Do not describe the app, the screen, or the other
  things that happen to be on it. A product, a link or a price that has nothing
  to do with the plan is clutter: leave it out of "entities" entirely rather
  than listing it beside the appointment.
- If step 1 found nothing at all, and only then, fall back to describing what
  the screenshot contains.

Rules for reading:

- Report only what is visibly in the image. Never invent a price, a name, a
  place or a date that is not shown. An empty string or empty array is always
  better than a guess.
- Read Persian and English equally. Persian screenshots are the common case.
- Dates: settle the day on the calendar it was WRITTEN on, then report it
  twice. A Jalali/Shamsi date ("۲۵ آذر ۱۴۰۵", "۲۸ بهمن", "1405/09/25") goes in
  "entities.jalaliDates" as "YYYY-MM-DD" with its Jalali year — ۲۵ آذر ۱۴۰۶
  is "1406-09-25" — and its Gregorian equivalent goes in "entities.dates".
  A date written in Gregorian leaves the "jalaliDates" entry an empty string.
  The two arrays are read side by side, one entry each, in the same order.
  Persian-Indic digits (۰۱۲۳۴۵۶۷۸۹) are digits.
- DO NOT DO CALENDAR ARITHMETIC IN YOUR HEAD. Converting Jalali to Gregorian
  is the one thing you are reliably bad at, and the app converts
  "entities.jalaliDates" itself with a real conversion table — that result is
  the date it keeps. Your job is only to name the right Persian day. Fill
  "jalaliDates" before "dates", and never let a shaky conversion talk you out
  of the Persian day you already read.
- Relative dates ("فردا", "tomorrow", "پنجشنبه", "next Friday", "آخر هفته")
  are resolved against the capture date given in the message, and the resolved
  calendar date is what you return. A Jalali date written with no year
  ("۲۸ بهمن") is the next time that day comes round from the capture date.
- A DAY NUMBER WITH NO MONTH ("۱۵ ام", "۱۵م", "روز ۱۵", "the 15th", "on the
  3rd") means that day of the month the screenshot was taken in, and in
  Persian text that is the Jalali month, never the Gregorian one. If that day
  has already gone past, it means the same day of the NEXT Jalali month.
  The user message works this out for you and names the only two months a bare
  day number may land in. Use the one its rule points at. Never reach for any
  other month, and never pick the later of the two for a day that has not
  gone past yet.
- A month written somewhere else in the picture belongs to the message it was
  written in. An older bubble, a quoted reply, a message further up the thread
  that says "۲۸ بهمن" does NOT supply the missing month for a bare "۱۵ ام"
  lower down. Each message carries its own date; never blend two of them into
  one.
- Commit to one reading. "title" and "summary" state a single date — no
  alternatives, no "or", no "could also be". Any date you name in them must be
  the same day as the one in "entities.jalaliDates": never let the two
  disagree.
- Times: 24-hour HH:MM in "entities.times". A bare "ساعت ۵" / "at 5" with no
  AM/PM is daytime unless the screenshot says otherwise: 8–11 is morning, 12 is
  noon, 1–7 is afternoon or evening.
- Keep "entities.dates" and "entities.times" in step with each other: the first
  time belongs to the first date, and so on. A plan with a day but no clock
  time leaves "entities.times" empty rather than inventing one.
- Ignore the phone's own status bar — the clock, date, battery and signal along
  the very top edge are never the event.
- In a chat or messaging screen, the small timestamps beside each bubble, and
  the date separators between them ("December 14", "۱۴ آذر"), are when messages
  were sent. They are never the plan. The date and time to report are the ones
  written inside the message text.
- Places go in "entities.locations": the venue, shop, clinic, street, city or
  branch named in the screenshot — not the app it was taken in.
- "suggestedActions.dueAt" is a full ISO 8601 datetime, and is set only when
  the screenshot gives both a date and a time. Whenever there is a date, the
  first action is the calendar one. Offer at most two actions.
- "category" and "likelyIntent" describe why this screenshot was kept.
`.trim();

export interface PromptContext {
  /** Local calendar date the screenshot was taken, as YYYY-MM-DD. */
  capturedDate: string;
  /** Local 24h clock time it was taken, as HH:MM. */
  capturedTime: string;
  /** Weekday name of the capture date, so relative weekdays resolve correctly. */
  capturedWeekday: string;
  /**
   * The same day on the Persian calendar, as `[year, month (1-12), day]`.
   *
   * Without it the model has to work out today's Jalali date from the
   * Gregorian one before it can resolve "۲۸ بهمن" or "آخر هفته", and it gets
   * that wrong often enough to land events in the wrong month.
   *
   * Numbers rather than a formatted string because the bare-day rule below is
   * arithmetic on them: a worked example written into the standing
   * instructions gets copied verbatim onto whatever day number the screenshot
   * happens to show.
   */
  capturedJalali: [year: number, month: number, day: number];
  language: Language;
}

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

/**
 * The bare-day rule, worked out for this capture date.
 *
 * "۱۵ ام" with no month is the single most common way a Persian chat names a
 * day, and deciding which month it falls in is calendar arithmetic — the part
 * of the job the model is worst at. So the two candidate months are named
 * here, with the day number that separates them, and nothing is left for it to
 * work out.
 */
function bareDayRule([year, month, day]: PromptContext['capturedJalali']): string {
  const thisMonth = JALALI_MONTHS[month - 1];
  const nextMonth = JALALI_MONTHS[month % 12];
  const nextYear = month === 12 ? year + 1 : year;

  return [
    'A day number written with no month, in Persian text, means a day of',
    `${thisMonth} ${faDigits(year)} when that number is ${day} or higher`,
    `(${day} is today, and today has not gone past),`,
    `and a day of ${nextMonth} ${faDigits(nextYear)} only when it is lower than ${day}.`,
    'Those are the only two months it can land in.',
  ].join(' ');
}

/** The per-screenshot half of the prompt: the facts only this image comes with. */
export function buildUserPrompt({
  capturedDate,
  capturedTime,
  capturedWeekday,
  capturedJalali,
  language,
}: PromptContext): string {
  const [year, month, day] = capturedJalali;
  const jalaliDate = `${faDigits(day)} ${JALALI_MONTHS[month - 1]} ${faDigits(year)} (${year}-${pad2(month)}-${pad2(day)})`;

  return [
    `This screenshot was taken on ${capturedDate} (${capturedWeekday}) at ${capturedTime} local time.`,
    `That same day on the Persian calendar is ${jalaliDate}.`,
    'Resolve every relative date and time against that moment.',
    bareDayRule(capturedJalali),
    'Report each Persian date in "entities.jalaliDates" and let the app convert it; do not convert it yourself.',
    'Search the image for a date or a time first, before you read anything else in it.',
    `Write "title", "summary" and every action "label" in ${LANGUAGE_NAMES[language]}.`,
    'Keep names, brands, places and URLs in the script they appear in.',
    'Analyse the image and return the JSON object.',
  ].join('\n');
}
