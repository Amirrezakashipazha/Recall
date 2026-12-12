import type { ScreenshotAnalysis } from '@/types';

import { normalizeAnalysis } from './analysisSchema';

/** One date/time reading, as produced by services/datevision (fields we use). */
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
