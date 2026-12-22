import {
  SCREENSHOT_CATEGORIES,
  type AnalysisSource,
  type ScreenshotAnalysis,
  type ScreenshotCategory,
  type SuggestedAction,
  type SuggestedActionType,
} from '@/types';

import { applyJalaliDates } from './jalaliDates';

const ACTION_TYPES: SuggestedActionType[] = [
  'wishlist',
  'price_watch',
  'reminder',
  'calendar',
  'map',
  'open_url',
  'reply',
  'read_later',
  'note',
  'archive',
];

/**
 * JSON Schema handed to the model's structured-output constraint.
 *
 * Every field is `required` and empty values are used for "not present" —
 * structured outputs need `additionalProperties: false` everywhere, and a fully
 * required schema is far easier for the model to satisfy than a sparse one.
 *
 * Field order is load-bearing, not cosmetic. The model fills the object in the
 * order it is written (see `propertyOrdering` in visionPrompt.ts), so every
 * field it writes early is one it has to commit to before reading the rest of
 * the image. "When" comes first for that reason: a title written before the
 * date has been found describes the app the screenshot was taken in, while one
 * written after it names the plan the user actually screenshotted.
 */
export const SCREENSHOT_ANALYSIS_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: [
    'entities',
    'category',
    'likelyIntent',
    'title',
    'summary',
    'confidence',
    'tags',
    'suggestedActions',
  ],
  properties: {
    entities: {
      type: 'object',
      additionalProperties: false,
      // Dates and times first: everything else in the screenshot is read in
      // the light of whether there is a plan in it. The Jalali reading comes
      // before the Gregorian one so the Persian date is settled first and the
      // Gregorian is derived from it, not the other way round.
      required: [
        'jalaliDates',
        'dates',
        'times',
        'locations',
        'people',
        'products',
        'brands',
        'prices',
        'urls',
      ],
      properties: {
        jalaliDates: {
          type: 'array',
          description:
            'The same dates as "dates", written on the Persian (Jalali) calendar: "YYYY-MM-DD" with a Jalali year such as 1405 — ۱۵ بهمن ۱۴۰۵ is "1405-11-15". One entry per entry of "dates", in the same order, and an empty string where the screenshot wrote a Gregorian date. Fill this in before "dates": the app converts these to Gregorian itself, and the result is the date it keeps.',
          items: { type: 'string', description: 'Jalali YYYY-MM-DD, or empty string.' },
        },
        dates: {
          type: 'array',
          description:
            'Every calendar date the screenshot refers to — the first search of the image, before anything else is read. Look for them anywhere: message text, captions, posters, tickets, forms, headings. Each entry is the same day as the "jalaliDates" entry beside it.',
          items: { type: 'string', description: 'ISO 8601 date (YYYY-MM-DD) where resolvable.' },
        },
        times: {
          type: 'array',
          description:
            'Every clock time the screenshot refers to, in the same order as the dates they belong with.',
          items: { type: 'string', description: '24h HH:MM.' },
        },
        locations: {
          type: 'array',
          description:
            'Where the thing happens: venue, shop, clinic, street, city or branch. When a date or time was found, the place that goes with it comes first.',
          items: { type: 'string' },
        },
        people: { type: 'array', items: { type: 'string' } },
        products: { type: 'array', items: { type: 'string' } },
        brands: { type: 'array', items: { type: 'string' } },
        prices: {
          type: 'array',
          items: {
            type: 'object',
            additionalProperties: false,
            required: ['amount', 'currency'],
            properties: {
              amount: { type: 'number' },
              currency: { type: 'string', description: 'ISO 4217 code, or empty string.' },
            },
          },
        },
        urls: { type: 'array', items: { type: 'string' } },
      },
    },
    category: { type: 'string', enum: SCREENSHOT_CATEGORIES },
    likelyIntent: {
      type: 'string',
      description:
        'Why the user probably took this screenshot, as a snake_case verb phrase. When entities.dates or entities.times has anything in it, this is almost always a plan the user has to be somewhere or do something: attend_event, catch_flight, keep_appointment, meet_someone, set_reminder. Otherwise: consider_purchase, visit_later, reply_later, read_later, keep_record. Empty string if genuinely unclear.',
    },
    title: {
      type: 'string',
      description:
        'Short, human title. When a date or a time was found, the title is that plan — what happens and when, e.g. "Cafe with Raja, tomorrow 19:40" — never the name of the app or screen it was taken in. No trailing punctuation.',
    },
    summary: {
      type: 'string',
      description:
        'One or two sentences. When a date or a time was found, the first sentence says when and where, and nothing else in the screenshot is mentioned unless it belongs to that plan. Otherwise, what the screenshot contains.',
    },
    confidence: {
      type: 'number',
      description: 'How confident you are in the category, from 0 to 1.',
    },
    tags: {
      type: 'array',
      items: { type: 'string', description: 'Lowercase keyword, no leading hash.' },
    },
    suggestedActions: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['type', 'label', 'dueAt', 'url', 'query'],
        properties: {
          type: { type: 'string', enum: ACTION_TYPES },
          label: { type: 'string', description: 'Button text, 1-4 words, sentence case.' },
          dueAt: {
            type: 'string',
            description: 'ISO 8601 datetime the action refers to, or empty string.',
          },
          url: { type: 'string', description: 'Relevant URL, or empty string.' },
          query: { type: 'string', description: 'Map or search query, or empty string.' },
        },
      },
    },
  },
} as const;

function clean(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return trimmed.length ? trimmed : undefined;
}

function stringArray(value: unknown, limit = 12): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .map(clean)
    .filter((entry): entry is string => Boolean(entry))
    .slice(0, limit);
}

/**
 * The same, but holding its positions.
 *
 * `entities.dates` and `entities.jalaliDates` are paired by index, and the
 * empty strings in the Jalali one are what the pairing is made of — dropping
 * them would slide every later date onto the wrong day.
 */
function positionalArray(value: unknown, limit = 12): string[] {
  if (!Array.isArray(value)) return [];
  return value.slice(0, limit).map((entry) => clean(entry) ?? '');
}

/**
 * Coerces whatever came back into a valid {@link ScreenshotAnalysis}.
 *
 * Structured outputs make this mostly a formality, but the pipeline must never
 * put a half-shaped object into the database — a bad analysis would be visible
 * on Home forever.
 */
export function normalizeAnalysis(raw: unknown, source: AnalysisSource): ScreenshotAnalysis {
  const input = (raw ?? {}) as Record<string, unknown>;
  const entities = (input.entities ?? {}) as Record<string, unknown>;

  const category = SCREENSHOT_CATEGORIES.includes(input.category as ScreenshotCategory)
    ? (input.category as ScreenshotCategory)
    : 'other';

  const confidence = typeof input.confidence === 'number' && Number.isFinite(input.confidence)
    ? Math.min(1, Math.max(0, input.confidence))
    : 0.5;

  const prices: { amount: number; currency?: string }[] = [];
  if (Array.isArray(entities.prices)) {
    for (const entry of entities.prices.slice(0, 8)) {
      const price = (entry ?? {}) as Record<string, unknown>;
      const amount = typeof price.amount === 'number' ? price.amount : Number(price.amount);
      if (!Number.isFinite(amount)) continue;
      prices.push({ amount, currency: clean(price.currency) });
    }
  }

  const suggestedActions: SuggestedAction[] = [];
  if (Array.isArray(input.suggestedActions)) {
    for (const entry of input.suggestedActions) {
      if (suggestedActions.length >= 4) break;

      const action = (entry ?? {}) as Record<string, unknown>;
      const label = clean(action.label);
      if (!label || !ACTION_TYPES.includes(action.type as SuggestedActionType)) continue;

      suggestedActions.push({
        type: action.type as SuggestedActionType,
        label,
        dueAt: clean(action.dueAt),
        url: clean(action.url),
        query: clean(action.query),
      });
    }
  }

  // The model resolves Persian dates well and converts them badly, so every
  // date it also gave a Jalali reading for is converted here instead.
  const reconciled = applyJalaliDates(
    positionalArray(entities.dates),
    positionalArray(entities.jalaliDates),
    suggestedActions
  );

  return {
    title: clean(input.title) ?? 'Screenshot',
    summary: clean(input.summary) ?? '',
    category,
    confidence,
    likelyIntent: clean(input.likelyIntent),
    entities: {
      people: stringArray(entities.people),
      products: stringArray(entities.products),
      brands: stringArray(entities.brands),
      locations: stringArray(entities.locations),
      prices,
      dates: reconciled.dates.filter(Boolean),
      times: stringArray(entities.times),
      urls: stringArray(entities.urls),
    },
    tags: stringArray(input.tags, 8).map((tag) => tag.toLowerCase().replace(/^#/, '')),
    suggestedActions: reconciled.actions,
    source,
  };
}
