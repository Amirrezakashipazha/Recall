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
- Dates: always return ISO 8601 (YYYY-MM-DD) in "entities.dates", converted to
  the Gregorian calendar. Jalali/Shamsi dates ("۲۵ آذر ۱۴۰۵", "۲۸ بهمن",
  "1405/09/25") must be converted, not copied. A Jalali date written with no
  year ("۲۸ بهمن") is the next time that day comes round from the capture date
  given in the message. Persian-Indic digits (۰۱۲۳۴۵۶۷۸۹) are digits.
- Relative dates ("فردا", "tomorrow", "پنجشنبه", "next Friday", "آخر هفته")
  are resolved against the capture date given in the message, and the resolved
  calendar date is what you return.
- A DAY NUMBER WITH NO MONTH ("۱۵ ام", "۱۵م", "روز ۱۵", "the 15th", "on the
  3rd") means that day of the month the screenshot was taken in. If that day
  has already gone past, it means the same day of the NEXT month. Never reach
  for a month that was not written and is not the capture month or the one
  after it.
  In Persian text the month is the Jalali one, not the Gregorian: with a
  capture date of ۱ دی ۱۴۰۵, "۱۵ ام" is ۱۵ دی ۱۴۰۵ — which is 2027-01-05, not
  the 15th of December and not any day in آذر. With a capture date of
  ۲۰ دی ۱۴۰۵, the same "۱۵ ام" is ۱۵ بهمن ۱۴۰۵, because the 15th of دی has
  already passed.
  Work the month out on the Persian calendar first, then convert the finished
  Jalali date to Gregorian once. Any date you name in "title" or "summary"
  must be the same day as the one in "entities.dates" — never convert twice
  and never let the two disagree.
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
   * The same day on the Persian calendar, e.g. "۱ دی ۱۴۰۵ (1405-10-01)".
   *
   * Without it the model has to work out today's Jalali date from the
   * Gregorian one before it can resolve "۲۸ بهمن" or "آخر هفته", and it gets
   * that wrong often enough to land events in the wrong month.
   */
  capturedJalali: string;
  language: Language;
}

/** The per-screenshot half of the prompt: the facts only this image comes with. */
export function buildUserPrompt({
  capturedDate,
  capturedTime,
  capturedWeekday,
  capturedJalali,
  language,
}: PromptContext): string {
  return [
    `This screenshot was taken on ${capturedDate} (${capturedWeekday}) at ${capturedTime} local time.`,
    `That same day on the Persian calendar is ${capturedJalali}.`,
    'Resolve every relative date and time against that moment, and return the Gregorian result.',
    'Search the image for a date or a time first, before you read anything else in it.',
    `Write "title", "summary" and every action "label" in ${LANGUAGE_NAMES[language]}.`,
    'Keep names, brands, places and URLs in the script they appear in.',
    'Analyse the image and return the JSON object.',
  ].join('\n');
}
