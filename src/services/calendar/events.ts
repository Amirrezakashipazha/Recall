import type { ScreenshotCategory, ScreenshotRecord } from '@/types';

/**
 * The saved moments, read back out of the screenshots that carry them.
 *
 * Recall has no event table: a date is something a screenshot turned out to
 * contain, so the calendar is a view over the library rather than a second
 * store that could fall out of step with it.
 */

export interface CalendarEvent {
  /** Stable across refreshes: one screenshot can sit on several days. */
  id: string;
  recordId: string;
  /** The Gregorian day it falls on, "YYYY-MM-DD", in device time. */
  day: string;
  /** Epoch ms of the moment itself, absent when only a day was found. */
  at?: number;
  /** What the screenshot said, short enough for a chip. */
  label: string;
  category: ScreenshotCategory | null;
}

/** A title DateVision wrote from the date alone — the date is not a label. */
const DATE_TITLE = /^\d{4}-\d{2}-\d{2}(?: \d{2}:\d{2})?$/;

const BARE_DATE = /^\d{4}-\d{2}-\d{2}$/;

function pad2(value: number): string {
  return value < 10 ? `0${value}` : String(value);
}

/** The local day an instant falls on — never UTC, or late evenings slide a day. */
export function dayKey(date: Date): string {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

/**
 * What to write on the chip.
 *
 * A screenshot read only for its date is titled with that date, which says
 * nothing a cell in the grid does not already say — the line it was found on
 * is more use.
 */
function labelOf(record: ScreenshotRecord): string {
  const title = record.title?.trim();
  if (title && !DATE_TITLE.test(title)) return title;

  const snippet = record.summary?.split('·')[0].trim();
  return snippet || title || '';
}

/**
 * Every day a record points at, with a time where one is known.
 *
 * A screenshot can name several days; each becomes its own event. The timed
 * reading wins when both land on the same day — "Friday 18:00" and "Friday"
 * are one appointment, not two.
 */
function momentsOf(record: ScreenshotRecord): Map<string, number | undefined> {
  const days = new Map<string, number | undefined>();
  const analysis = record.analysis;
  if (!analysis) return days;

  for (const action of analysis.suggestedActions) {
    if (!action.dueAt) continue;
    const at = Date.parse(action.dueAt);
    if (!Number.isFinite(at)) continue;
    days.set(dayKey(new Date(at)), at);
  }

  for (const date of analysis.entities.dates ?? []) {
    if (!BARE_DATE.test(date) || days.has(date)) continue;
    days.set(date, undefined);
  }

  return days;
}

/** Turns the library into events, newest day last. */
export function eventsFrom(records: ScreenshotRecord[]): CalendarEvent[] {
  const events: CalendarEvent[] = [];

  for (const record of records) {
    if (record.status === 'withheld') continue;
    for (const [day, at] of momentsOf(record)) {
      events.push({
        id: `${record.id}:${day}`,
        recordId: record.id,
        day,
        at,
        label: labelOf(record),
        category: record.category ?? null,
      });
    }
  }

  return events;
}

/**
 * Events keyed by day, each day ordered the way a calendar reads it: the ones
 * that take the whole day first, then the rest by the clock.
 */
export function groupByDay(events: CalendarEvent[]): Map<string, CalendarEvent[]> {
  const byDay = new Map<string, CalendarEvent[]>();

  for (const event of events) {
    const existing = byDay.get(event.day);
    if (existing) existing.push(event);
    else byDay.set(event.day, [event]);
  }

  for (const day of byDay.values()) {
    day.sort((a, b) => (a.at ?? -1) - (b.at ?? -1));
  }

  return byDay;
}
