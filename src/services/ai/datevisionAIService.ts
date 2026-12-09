import type { ScreenshotAnalysis } from '@/types';

import { config } from '@/services/config';
import { log } from '@/services/logger';

import { normalizeAnalysis } from './analysisSchema';
import {
  PermanentAIError,
  TransientAIError,
  type AnalysisContext,
  type ScreenshotAIService,
} from './types';

/** CPU OCR + NER on a phone screenshot can take a while; be patient. */
const REQUEST_TIMEOUT_MS = 90_000;

/** One date/time reading, as returned by datevision_api.py (fields we use). */
interface DatevisionReading {
  status?: string;
  date?: string | null;
  time?: string | null;
  time_candidates?: string[];
  raw_text?: string;
}

/** Top-level response: either one reading, or `candidates` when ambiguous. */
export interface DatevisionResponse extends DatevisionReading {
  candidates?: DatevisionReading[];
  error?: string;
}

/** Local calendar date (YYYY-MM-DD) of an epoch-ms timestamp, on the device clock. */
function localDate(epochMs: number): string {
  const d = new Date(epochMs);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** Combines a DateVision date and 24h time into an ISO 8601 instant, in device time. */
function toDueAt(date: string, time: string): string | undefined {
  const [y, mo, d] = date.split('-').map(Number);
  const [h, mi] = time.split(':').map(Number);
  const when = new Date(y, mo - 1, d, h, mi);
  return Number.isNaN(when.getTime()) ? undefined : when.toISOString();
}

function unique<T>(values: (T | null | undefined)[]): T[] {
  return [...new Set(values.filter((v): v is T => v != null && v !== ''))];
}

/**
 * Maps a DateVision reading onto Recall's analysis shape.
 *
 * DateVision only reads dates and times, so this is a partial analysis: the
 * category is `events` when a date was found, and the one suggested action is
 * "add to calendar" — offered only when both a date and an exact time exist.
 */
export function toAnalysis(response: DatevisionResponse): ScreenshotAnalysis {
  const readings = response.candidates?.length ? response.candidates : [response];

  const dates = unique(readings.map((r) => r.date));
  const times = unique(
    readings.flatMap((r) => [r.time, ...(r.time_candidates ?? [])])
  );

  const exact = readings.find((r) => r.date && r.time);
  const dueAt = exact?.date && exact.time ? toDueAt(exact.date, exact.time) : undefined;

  const status = response.status ?? 'not_found';
  const confidence =
    status === 'complete' ? 0.9 : status === 'partial' || status === 'ambiguous' ? 0.6 : 0.1;

  const snippets = unique(readings.map((r) => r.raw_text?.trim())).join(' · ');
  const headline = exact ? `${exact.date} ${exact.time}` : dates[0];

  return normalizeAnalysis(
    {
      title: headline ?? 'Screenshot',
      summary: dates.length || times.length
        ? snippets.slice(0, 240) || 'Date and time found in this screenshot.'
        : 'No date or time was found in this screenshot.',
      category: dates.length ? 'events' : 'other',
      confidence,
      entities: {
        people: [],
        products: [],
        brands: [],
        locations: [],
        prices: [],
        dates,
        times,
        urls: [],
      },
      tags: ['date-time'],
      suggestedActions:
        dueAt && exact?.date
          ? [{ type: 'calendar', label: 'Add to calendar', dueAt, url: '', query: '' }]
          : [],
    },
    'datevision'
  );
}

/**
 * Date and time extraction through the DateVision model bundled in `./datevision`.
 *
 * The model runs locally in a Docker container on the user's own machine. This client
 * posts the compressed screenshot as multipart `image` plus `reference_date`
 * (the screenshot's capture day, so "today"/"yesterday" resolve correctly), then
 * maps the reading into a `ScreenshotAnalysis`.
 */
class DatevisionScreenshotAIService implements ScreenshotAIService {
  readonly name = 'datevision' as const;

  isConfigured(): boolean {
    return Boolean(config.datevisionApiUrl);
  }

  async analyze(screenshotUri: string, context: AnalysisContext = {}): Promise<ScreenshotAnalysis> {
    const base = config.datevisionApiUrl;
    if (!base) {
      throw new PermanentAIError('EXPO_PUBLIC_DATEVISION_API_URL is not configured');
    }

    const form = new FormData();
    form.append('image', {
      uri: screenshotUri,
      name: 'screenshot.jpg',
      type: 'image/jpeg',
    } as unknown as Blob);
    form.append('reference_date', localDate(context.capturedAt ?? Date.now()));

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

    let response: Response;
    try {
      response = await fetch(`${base.replace(/\/+$/, '')}/api/v1/analyze`, {
        method: 'POST',
        body: form,
        signal: controller.signal,
      });
    } catch (error) {
      // Offline, wrong LAN address, or timeout — retry later.
      throw new TransientAIError(
        error instanceof Error ? error.message : 'DateVision request failed'
      );
    } finally {
      clearTimeout(timeout);
    }

    if (!response.ok) {
      const detail = await response.text().catch(() => '');

      if (response.status >= 500 || response.status === 429) {
        throw new TransientAIError(`DateVision API returned ${response.status}`);
      }

      throw new PermanentAIError(
        `DateVision API returned ${response.status}: ${detail.slice(0, 200)}`
      );
    }

    const payload = (await response.json()) as DatevisionResponse;

    if (payload.error) {
      throw new PermanentAIError(payload.error);
    }

    log.debug('ai', `datevision analyzed ${context.assetId ?? screenshotUri}`);
    return toAnalysis(payload);
  }
}

export const datevisionAIService: ScreenshotAIService = new DatevisionScreenshotAIService();
