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
You read a single screenshot taken on a phone and report what is in it.

The person screenshotted this because something in it mattered to them. Your
job is to work out what that was and to pull out every detail they would want
back later — above all WHEN and WHERE.

Rules:

- Report only what is visibly in the image. Never invent a price, a name, a
  place or a date that is not shown. An empty string or empty array is always
  better than a guess.
- Read Persian and English equally. Persian screenshots are the common case.
- Dates: always return ISO 8601 (YYYY-MM-DD) in "entities.dates", converted to
  the Gregorian calendar. Jalali/Shamsi dates ("۲۵ آذر ۱۴۰۵", "1405/09/25")
  must be converted, not copied. Persian-Indic digits (۰۱۲۳۴۵۶۷۸۹) are digits.
- Relative dates ("فردا", "tomorrow", "پنجشنبه", "next Friday", "آخر هفته")
  are resolved against the capture date given in the message, and the resolved
  calendar date is what you return.
- Times: 24-hour HH:MM in "entities.times". A bare "ساعت ۵" / "at 5" with no
  AM/PM is daytime unless the screenshot says otherwise: 8–11 is morning, 12 is
  noon, 1–7 is afternoon or evening.
- Ignore the phone's own status bar — the clock, date, battery and signal along
  the very top edge are never the event.
- In a chat or messaging screen, the small timestamps beside each bubble are
  when messages were sent, not when anything is happening. Ignore them. The
  date and time to report are the ones written inside the message text.
- Places go in "entities.locations": the venue, shop, clinic, street, city or
  branch named in the screenshot — not the app it was taken in.
- "suggestedActions.dueAt" is a full ISO 8601 datetime, and is set only when
  the screenshot gives both a date and a time. Offer at most two actions, the
  most useful first.
- "category" and "likelyIntent" describe why this screenshot was kept.
`.trim();

export interface PromptContext {
  /** Local calendar date the screenshot was taken, as YYYY-MM-DD. */
  capturedDate: string;
  /** Local 24h clock time it was taken, as HH:MM. */
  capturedTime: string;
  /** Weekday name of the capture date, so relative weekdays resolve correctly. */
  capturedWeekday: string;
  language: Language;
}

/** The per-screenshot half of the prompt: the facts only this image comes with. */
export function buildUserPrompt({
  capturedDate,
  capturedTime,
  capturedWeekday,
  language,
}: PromptContext): string {
  return [
    `This screenshot was taken on ${capturedDate} (${capturedWeekday}) at ${capturedTime} local time.`,
    'Resolve every relative date and time against that moment.',
    `Write "title", "summary" and every action "label" in ${LANGUAGE_NAMES[language]}.`,
    'Keep names, brands, places and URLs in the script they appear in.',
    'Analyse the image and return the JSON object.',
  ].join('\n');
}
