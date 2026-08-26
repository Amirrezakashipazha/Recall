/**
 * Recall's screenshot analysis endpoint (Supabase Edge Function, Deno).
 *
 * This is the only place that holds the model API key. The mobile app posts a
 * compressed screenshot here and gets structured JSON back — a key shipped
 * inside the app binary would be readable by anyone who unzips it.
 *
 * Deploy:
 *   supabase secrets set GEMINI_API_KEY=...
 *   supabase functions deploy analyze-screenshot
 */

import { GoogleGenAI } from 'npm:@google/genai@^2.18.0';

/**
 * Overridable because free-tier model availability moves around: if this model
 * is not free on your project, set GEMINI_MODEL to a Flash-Lite variant rather
 * than editing and redeploying.
 */
const MODEL = Deno.env.get('GEMINI_MODEL') ?? 'gemini-3.7-flash';
const MAX_IMAGE_BYTES = 6 * 1024 * 1024;

const CORS_HEADERS = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': 'authorization, x-client-info, apikey, content-type',
  'access-control-allow-methods': 'POST, OPTIONS',
};

const CATEGORIES = [
  'shopping',
  'places',
  'food',
  'events',
  'travel',
  'messages',
  'tasks',
  'ideas',
  'reading',
  'entertainment',
  'receipts',
  'other',
];

const ACTION_TYPES = [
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
 * Must stay in sync with `src/services/ai/analysisSchema.ts` — the two live on
 * opposite sides of the runtime boundary, so they cannot share an import.
 */
const ANALYSIS_SCHEMA = {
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
    title: { type: 'string', description: 'Short human title. No trailing punctuation.' },
    summary: { type: 'string', description: 'One or two sentences on what this screenshot shows.' },
    category: { type: 'string', enum: CATEGORIES },
    confidence: { type: 'number', description: 'Confidence in the category, 0 to 1.' },
    likelyIntent: {
      type: 'string',
      description:
        'Why the user probably took this screenshot, snake_case: consider_purchase, compare_prices, visit_later, try_recipe, book_table, attend_event, catch_flight, reply_later, follow_up, read_later, watch_later, remember_detail, keep_record, do_task. Empty string if genuinely unclear.',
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
        dates: { type: 'array', items: { type: 'string', description: 'ISO 8601 YYYY-MM-DD.' } },
        times: { type: 'array', items: { type: 'string', description: '24h HH:MM.' } },
        urls: { type: 'array', items: { type: 'string' } },
      },
    },
    tags: { type: 'array', items: { type: 'string', description: 'Lowercase keyword, no hash.' } },
    suggestedActions: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['type', 'label', 'dueAt', 'url', 'query'],
        properties: {
          type: { type: 'string', enum: ACTION_TYPES },
          label: { type: 'string', description: 'Button text, 1-4 words, sentence case.' },
          dueAt: { type: 'string', description: 'ISO 8601 datetime, or empty string.' },
          url: { type: 'string', description: 'Relevant URL, or empty string.' },
          query: { type: 'string', description: 'Map or search query, or empty string.' },
        },
      },
    },
  },
};

const SYSTEM_PROMPT = `You read a single phone screenshot and return structured information about it.

Recall organises screenshots automatically. The user never labelled this image and will never be asked to — your output is what they see.

Two things matter most:

Intent over classification. A category alone is not actionable. Work out why someone screenshotted this: a product page is usually consider_purchase, a restaurant is visit_later, a chat thread is reply_later, a boarding pass is catch_flight, an article is read_later. Set likelyIntent to an empty string only when the screenshot genuinely gives you nothing to go on.

Read what is actually on screen. Extract prices, dates, times, names, places and URLs from the pixels. Do not invent a price that is not shown or a date that is not written. Resolve relative dates ("tomorrow", "Fri") against the capture timestamp you are given, and emit ISO 8601.

Titles are the name of the thing, not a description of the image: "Sony WH-1000XM6", not "Screenshot of headphones on a shopping site". Keep summaries to one or two plain sentences.

Suggest at most two actions, and only ones that follow from the intent. A saved article does not need a calendar entry.

If the screenshot shows credentials, one-time codes, recovery phrases, card numbers, identity documents or medical records, set category to "other", leave every entity array empty, and use the summary line "Sensitive content — not analysed."`;

/**
 * Only free text the model writes itself gets translated — enum fields
 * (`category`, `likelyIntent`, `suggestedActions[].type`) must stay in
 * English since the app matches on them, and extracted entity values should
 * stay in whatever language they appear on screen rather than being guessed
 * at by the model.
 */
const LANGUAGE_INSTRUCTIONS: Record<string, string> = {
  fa: 'Write "title", "summary", "tags" and every "suggestedActions[].label" in Persian (Farsi). Keep "category", "likelyIntent" and "suggestedActions[].type" as their exact English enum values — never translate those. Leave extracted entity values (people, products, brands, locations) in whatever language they appear on screen.',
};

Deno.serve(async (request: Request) => {
  if (request.method === 'OPTIONS') {
    return new Response('ok', { headers: CORS_HEADERS });
  }

  if (request.method !== 'POST') {
    return json({ error: 'Method not allowed' }, 405);
  }

  const apiKey = Deno.env.get('GEMINI_API_KEY');
  if (!apiKey) {
    return json({ error: 'GEMINI_API_KEY is not configured' }, 500);
  }

  let body: {
    image?: { base64?: string; mimeType?: string };
    capturedAt?: number;
    timezoneOffsetMinutes?: number;
    language?: string;
  };

  try {
    body = await request.json();
  } catch {
    return json({ error: 'Invalid JSON body' }, 400);
  }

  const base64 = body.image?.base64;
  if (!base64) {
    return json({ error: 'Missing image.base64' }, 400);
  }
  if (base64.length > MAX_IMAGE_BYTES) {
    return json({ error: 'Image too large' }, 413);
  }

  const mediaType = body.image?.mimeType ?? 'image/jpeg';
  const capturedAt = body.capturedAt ?? Date.now();
  const offsetMinutes = body.timezoneOffsetMinutes ?? 0;
  const localCaptureTime = new Date(capturedAt - offsetMinutes * 60_000).toISOString();

  const client = new GoogleGenAI({ apiKey });

  const languageInstruction = body.language ? LANGUAGE_INSTRUCTIONS[body.language] : undefined;
  const systemInstruction = languageInstruction
    ? `${SYSTEM_PROMPT}\n\n${languageInstruction}`
    : SYSTEM_PROMPT;

  try {
    const interaction = await client.interactions.create({
      model: MODEL,
      system_instruction: systemInstruction,
      input: [
        { type: 'image', data: base64, mime_type: mediaType },
        {
          type: 'text',
          text: `This screenshot was captured at ${localCaptureTime} in the user's local time. Resolve any relative dates against it.`,
        },
      ],
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: ANALYSIS_SCHEMA,
      },
    });

    const text = interaction.output_text;

    // A safety block comes back as a well-formed interaction with no text
    // rather than throwing, so an empty output is the refusal path.
    if (!text) {
      return json({ error: 'Model returned no analysis' }, 502);
    }

    let analysis: unknown;
    try {
      analysis = JSON.parse(text);
    } catch {
      return json({ error: 'Model returned malformed JSON' }, 502);
    }

    return json({ analysis, model: MODEL });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Analysis failed';
    console.error('[recall] analysis failed', message);
    return json({ error: message }, statusFor(error));
  }
});

/**
 * The client only retries on 429 and 5xx, so quota and availability failures
 * have to surface as those. Free-tier daily limits are the common case here —
 * reporting one as a permanent error silently drops the screenshot.
 */
function statusFor(error: unknown): number {
  const status = (error as { status?: unknown } | null)?.status;
  if (typeof status === 'number') return status;

  const message = error instanceof Error ? error.message : '';
  if (/RESOURCE_EXHAUSTED|quota|rate.?limit|too many requests/i.test(message)) return 429;
  if (/UNAVAILABLE|INTERNAL|DEADLINE_EXCEEDED|overloaded/i.test(message)) return 503;
  return 502;
}

function json(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { ...CORS_HEADERS, 'content-type': 'application/json' },
  });
}
