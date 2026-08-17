import type { ScreenshotAnalysis } from '@/types';

import { normalizeAnalysis } from './analysisSchema';
import type { AnalysisContext, ScreenshotAIService } from './types';

/**
 * Stand-in analyzer used to prove the zero-input pipeline end to end before any
 * network is involved.
 *
 * It does not look at the image — it picks a scenario deterministically from the
 * asset id so the same screenshot always yields the same result, which makes the
 * "take a screenshot, watch it appear" demo reproducible.
 */
class MockScreenshotAIService implements ScreenshotAIService {
  readonly name = 'mock' as const;

  isConfigured(): boolean {
    return true;
  }

  async analyze(screenshotUri: string, context: AnalysisContext = {}): Promise<ScreenshotAnalysis> {
    // Real analysis takes a beat; keeping that here means the queue, the
    // "processing" state and the UI transitions all get exercised.
    await delay(500 + (hash(context.assetId ?? screenshotUri) % 900));

    const capturedAt = context.capturedAt ?? Date.now();
    const scenarios = buildScenarios(capturedAt);
    const index = hash(context.assetId ?? screenshotUri) % scenarios.length;

    return normalizeAnalysis(scenarios[index], 'mock');
  }
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Small, stable, non-cryptographic string hash (FNV-1a). */
function hash(value: string): number {
  let result = 0x811c9dc5;
  for (let i = 0; i < value.length; i++) {
    result ^= value.charCodeAt(i);
    result = Math.imul(result, 0x01000193);
  }
  return Math.abs(result);
}

function isoDate(base: number, dayOffset: number): string {
  const date = new Date(base + dayOffset * 86_400_000);
  return date.toISOString().slice(0, 10);
}

function isoDateTime(base: number, dayOffset: number, hour: number, minute: number): string {
  const date = new Date(base + dayOffset * 86_400_000);
  date.setHours(hour, minute, 0, 0);
  return date.toISOString();
}

function buildScenarios(capturedAt: number): unknown[] {
  return [
    {
      title: 'Sony WH-1000XM6',
      summary: 'Noise-cancelling headphones listed at $449 with free returns.',
      category: 'shopping',
      confidence: 0.94,
      likelyIntent: 'consider_purchase',
      entities: {
        products: ['Sony WH-1000XM6'],
        brands: ['Sony'],
        prices: [{ amount: 449, currency: 'USD' }],
      },
      tags: ['headphones', 'audio', 'wishlist'],
      suggestedActions: [
        { type: 'wishlist', label: 'Save to Wishlist' },
        { type: 'price_watch', label: 'Watch price' },
      ],
    },
    {
      title: 'Flight to New York',
      summary: `Departs ${isoDate(capturedAt, 1)} at 8:35 AM from gate B12.`,
      category: 'travel',
      confidence: 0.91,
      likelyIntent: 'catch_flight',
      entities: {
        locations: ['New York', 'JFK'],
        dates: [isoDate(capturedAt, 1)],
        times: ['08:35'],
      },
      tags: ['flight', 'travel', 'boarding pass'],
      suggestedActions: [
        { type: 'reminder', label: 'Set reminder', dueAt: isoDateTime(capturedAt, 1, 6, 30) },
        { type: 'calendar', label: 'Add to calendar', dueAt: isoDateTime(capturedAt, 1, 8, 35) },
      ],
    },
    {
      title: 'Conversation with Sarah',
      summary: 'Sarah asked about dinner plans and is waiting on an answer.',
      category: 'messages',
      confidence: 0.88,
      likelyIntent: 'reply_later',
      entities: { people: ['Sarah'] },
      tags: ['message', 'reply', 'dinner'],
      suggestedActions: [
        { type: 'reply', label: 'Remind me tonight', dueAt: isoDateTime(capturedAt, 0, 20, 0) },
      ],
    },
    {
      title: 'Tsuta Ramen',
      summary: 'Ramen restaurant in Shibuya, open until 10pm, no reservations.',
      category: 'places',
      confidence: 0.9,
      likelyIntent: 'visit_later',
      entities: { locations: ['Shibuya, Tokyo'], brands: ['Tsuta'] },
      tags: ['ramen', 'restaurant', 'tokyo'],
      suggestedActions: [{ type: 'map', label: 'Open in Maps', query: 'Tsuta Ramen Shibuya' }],
    },
    {
      title: 'Phoebe Bridgers — Live',
      summary: `Concert on ${isoDate(capturedAt, 12)}, doors at 7:00 PM. Tickets from $62.`,
      category: 'events',
      confidence: 0.89,
      likelyIntent: 'attend_event',
      entities: {
        people: ['Phoebe Bridgers'],
        dates: [isoDate(capturedAt, 12)],
        times: ['19:00'],
        prices: [{ amount: 62, currency: 'USD' }],
      },
      tags: ['concert', 'music', 'tickets'],
      suggestedActions: [
        { type: 'calendar', label: 'Add to calendar', dueAt: isoDateTime(capturedAt, 12, 19, 0) },
      ],
    },
    {
      title: 'The Case Against Productivity',
      summary: 'Long-form essay saved to read later. Roughly a 14 minute read.',
      category: 'reading',
      confidence: 0.85,
      likelyIntent: 'read_later',
      entities: { urls: ['https://example.com/the-case-against-productivity'] },
      tags: ['essay', 'reading', 'longform'],
      suggestedActions: [{ type: 'read_later', label: 'Read later' }],
    },
    {
      title: 'Miso butter pasta',
      summary: 'Weeknight recipe: 20 minutes, six ingredients, serves two.',
      category: 'food',
      confidence: 0.87,
      likelyIntent: 'try_recipe',
      entities: { products: ['miso paste', 'butter', 'linguine'] },
      tags: ['recipe', 'pasta', 'weeknight'],
      suggestedActions: [{ type: 'note', label: 'Save recipe' }],
    },
    {
      title: 'Blue Bottle receipt',
      summary: 'Card payment of $8.40 on ' + isoDate(capturedAt, 0) + '.',
      category: 'receipts',
      confidence: 0.92,
      likelyIntent: 'keep_record',
      entities: {
        brands: ['Blue Bottle Coffee'],
        prices: [{ amount: 8.4, currency: 'USD' }],
        dates: [isoDate(capturedAt, 0)],
      },
      tags: ['receipt', 'coffee', 'expense'],
      suggestedActions: [{ type: 'archive', label: 'File receipt' }],
    },
    {
      title: 'Renew passport',
      summary: 'Checklist of documents needed before the appointment.',
      category: 'tasks',
      confidence: 0.83,
      likelyIntent: 'do_task',
      entities: { dates: [isoDate(capturedAt, 5)] },
      tags: ['todo', 'passport', 'admin'],
      suggestedActions: [
        { type: 'reminder', label: 'Set reminder', dueAt: isoDateTime(capturedAt, 4, 9, 0) },
      ],
    },
    {
      title: 'Studio wall ideas',
      summary: 'Reference image for a warm, low-contrast workspace palette.',
      category: 'ideas',
      confidence: 0.72,
      likelyIntent: 'remember_detail',
      entities: {},
      tags: ['inspiration', 'interior', 'palette'],
      suggestedActions: [{ type: 'note', label: 'Add note' }],
    },
    {
      title: 'Watchlist: Perfect Days',
      summary: 'Film saved from a streaming app. Runtime 2h 4m.',
      category: 'entertainment',
      confidence: 0.86,
      likelyIntent: 'watch_later',
      entities: { products: ['Perfect Days'] },
      tags: ['film', 'watchlist'],
      suggestedActions: [{ type: 'read_later', label: 'Add to watchlist' }],
    },
  ];
}

export const mockAIService: ScreenshotAIService = new MockScreenshotAIService();
