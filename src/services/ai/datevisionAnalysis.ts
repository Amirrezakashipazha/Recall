import { namesDay } from '@/services/datevision/dayWording';
import type { ScreenshotAnalysis } from '@/types';

import { normalizeAnalysis } from './analysisSchema';

/** One date/time reading, as produced by services/datevision (fields we use). */
interface DatevisionReading {
  status?: string;
  date?: string | null;
  time?: string | null;
  time_candidates?: string[];
  raw_text?: string;
  normalized_text?: string;
  reference_date?: string;
  bbox?: number[][];
}

/** Top-level response: either one reading, or `candidates` when ambiguous. */
export interface DatevisionResponse extends DatevisionReading {
  candidates?: DatevisionReading[];
  error?: string;
}

const saysDay = (r: DatevisionReading) => namesDay(r.normalized_text ?? '');

/** Combines a DateVision date and 24h time into an ISO 8601 instant, in device time. */
function toDueAt(date: string, time: string): string | undefined {
  const [y, mo, d] = date.split('-').map(Number);
  const [h, mi] = time.split(':').map(Number);
  const when = new Date(y, mo - 1, d, h, mi);
  return Number.isNaN(when.getTime()) ? undefined : when.toISOString();
}

/**
 * "At 5" names two times. People rarely plan for the night without saying so:
 * 8 to 11 is read as morning, 12 as noon and 1 to 7 as afternoon. "06:40" is
 * not ambiguous: only a 24-hour clock is written with a leading zero.
 */
function likelyTime(candidates: string[] = [], text = '', writtenAt?: number): string | undefined {
  const padded = /(?<!\d)0\d:\d{2}(?!\d)/.exec(text)?.[0];
  if (padded && candidates.includes(padded)) return padded;
  const likely = candidates.find((time) => {
    const hour = Number(time.split(':')[0]);
    return hour >= 8 && hour < 20;
  });
  // "Today at 9", written at 20:46, is 21:00.
  if (writtenAt === undefined || !likely || minutesOf(likely) >= writtenAt) return likely;
  return candidates.find((time) => minutesOf(time) >= writtenAt) ?? likely;
}

const minutesOf = (time: string) => {
  const [hour, minute] = time.split(':').map(Number);
  return hour * 60 + minute;
};

function unique<T>(values: (T | null | undefined)[]): T[] {
  return [...new Set(values.filter((v): v is T => v != null && v !== ''))];
}

/**
 * Maps a DateVision reading onto Recall's analysis shape.
 *
 * DateVision only reads dates and times, so this is a partial analysis: the
 * category is `events` when a date was found, and the one suggested action is
 * "add to calendar" — offered only when both a date and an exact time exist.
 *
 * `writtenAt` gives the minute of the day a reading was written, when known.
 */
export function toAnalysis(
  response: DatevisionResponse,
  todayIso = '',
  writtenAt: (reading: DatevisionReading) => number | undefined = () => undefined
): ScreenshotAnalysis {
  const all = (response.candidates?.length ? response.candidates : [response]).map((r) => ({
    ...r,
    time:
      r.time ??
      likelyTime(
        r.time_candidates,
        r.normalized_text,
        // Only a plan for the day it was written on can already have passed.
        saysDay(r) && r.date === r.reference_date ? writtenAt(r) : undefined
      ),
  }));
  // The reading that names both a day and a time is the one to act on.
  const timed = all.filter((r) => r.date && r.time);
  const exact =
    timed.find((r) => saysDay(r) && r.date! >= todayIso) ?? timed.find(saysDay) ?? timed[0];
  // Once a day is written somewhere, an assumed "today" is only noise.
  const relevant = all.some(saysDay) ? all.filter(saysDay) : all;
  const readings = exact ? [exact, ...relevant.filter((r) => r !== exact)] : relevant;

  const dates = unique(readings.map((r) => r.date));
  const times = unique(readings.map((r) => r.time));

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
