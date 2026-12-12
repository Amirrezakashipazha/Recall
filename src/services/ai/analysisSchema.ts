import {
  SCREENSHOT_CATEGORIES,
  type ScreenshotAnalysis,
  type ScreenshotCategory,
  type SuggestedAction,
  type SuggestedActionType,
} from '@/types';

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
 */
export const SCREENSHOT_ANALYSIS_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: [
    'title',
    'summary',
    'category',
    'confidence',
    'likelyIntent',
    'entities',
    'tags',
    'suggestedActions',
  ],
  properties: {
    title: {
      type: 'string',
      description: 'Short, human title for the screenshot. No trailing punctuation.',
    },
    summary: {
      type: 'string',
      description: 'One or two sentences describing what this screenshot contains.',
    },
    category: { type: 'string', enum: SCREENSHOT_CATEGORIES },
    confidence: {
      type: 'number',
      description: 'How confident you are in the category, from 0 to 1.',
    },
    likelyIntent: {
      type: 'string',
      description:
        'Why the user probably took this screenshot, as a snake_case verb phrase such as consider_purchase, visit_later, reply_later, attend_event, catch_flight, read_later, keep_record. Empty string if genuinely unclear.',
    },
    entities: {
      type: 'object',
      additionalProperties: false,
      required: ['people', 'products', 'brands', 'locations', 'prices', 'dates', 'times', 'urls'],
      properties: {
        people: { type: 'array', items: { type: 'string' } },
        products: { type: 'array', items: { type: 'string' } },
        brands: { type: 'array', items: { type: 'string' } },
        locations: { type: 'array', items: { type: 'string' } },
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
        dates: {
          type: 'array',
          items: { type: 'string', description: 'ISO 8601 date (YYYY-MM-DD) where resolvable.' },
        },
        times: { type: 'array', items: { type: 'string', description: '24h HH:MM.' } },
        urls: { type: 'array', items: { type: 'string' } },
      },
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
 * Coerces whatever came back into a valid {@link ScreenshotAnalysis}.
 *
 * Structured outputs make this mostly a formality, but the pipeline must never
 * put a half-shaped object into the database — a bad analysis would be visible
 * on Home forever.
 */
export function normalizeAnalysis(
  raw: unknown,
  source: 'mock' | 'vision' | 'datevision'
): ScreenshotAnalysis {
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
      dates: stringArray(entities.dates),
      times: stringArray(entities.times),
      urls: stringArray(entities.urls),
    },
    tags: stringArray(input.tags, 8).map((tag) => tag.toLowerCase().replace(/^#/, '')),
    suggestedActions,
    source,
  };
}
