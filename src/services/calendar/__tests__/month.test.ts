/** The month grid, in both calendars, and the events laid onto it. */
import { strict as assert } from 'node:assert';
import { test } from 'node:test';

import { daysToIso, isoToDays } from '../../datevision/calendar';
import { eventsFrom, groupByDay } from '../events';
import { buildMonth, monthOf, shiftMonth, weekdayLabels } from '../month';
import type { ScreenshotRecord } from '../../../types';

const day = (iso: string) => isoToDays(iso);

test('an English month starts on Monday and borrows its neighbours', () => {
  const month = buildMonth(day('2026-01-15'), 'en');

  assert.equal(month.year, 2026);
  assert.equal(month.month, 1);
  // 1 January 2026 is a Thursday, so the week begins on 29 December.
  assert.equal(month.weeks[0][0].iso, '2025-12-29');
  assert.equal(month.weeks[0][0].inMonth, false);
  assert.equal(month.weeks[0][3].iso, '2026-01-01');
  assert.equal(month.weeks[0][3].date, 1);
  assert.equal(month.weeks.length, 5);
  assert.equal(month.weeks.at(-1)!.at(-1)!.iso, '2026-02-01');
  assert.equal(month.weeks.flat().filter((cell) => cell.inMonth).length, 31);
});

test('a Farsi month is Jalali and starts on Saturday', () => {
  // Nowruz 1405 fell on a Saturday, so the grid has no leading days.
  const month = buildMonth(day('2026-04-01'), 'fa');

  assert.equal(month.year, 1405);
  assert.equal(month.month, 1);
  assert.equal(month.weeks[0][0].iso, '2026-03-21');
  assert.deepEqual(
    month.weeks[0].map((cell) => cell.date),
    [1, 2, 3, 4, 5, 6, 7]
  );
  // Farvardin is one of the six 31-day months.
  assert.equal(month.weeks.flat().filter((cell) => cell.inMonth).length, 31);
});

test('each calendar has its own first day of the week', () => {
  assert.equal(weekdayLabels('fa')[0], 'ش');
  assert.equal(weekdayLabels('en').length, 7);
});

test('moving a month lands on the first of it, and wraps the year', () => {
  assert.equal(daysToIso(shiftMonth(day('2026-01-15'), 1, 'en')), '2026-02-01');
  assert.equal(daysToIso(shiftMonth(day('2026-01-15'), -1, 'en')), '2025-12-01');
  assert.equal(daysToIso(shiftMonth(day('2026-12-05'), 1, 'en')), '2027-01-01');
  // Dey is the tenth Jalali month; the eleventh starts on 21 January.
  assert.deepEqual(monthOf(day('2026-12-22'), 'fa'), { year: 1405, month: 10 });
  assert.equal(daysToIso(shiftMonth(day('2026-12-22'), 1, 'fa')), '2027-01-21');
});

// --------------------------------------------------------------------- events

function record(patch: Partial<ScreenshotRecord>): ScreenshotRecord {
  return {
    id: 'r1',
    assetId: 'a1',
    uri: 'file://a.png',
    createdAt: 0,
    detectedAt: 0,
    status: 'analyzed',
    privacy: 'safe',
    tags: [],
    needsAttention: false,
    updatedAt: 0,
    ...patch,
  } as ScreenshotRecord;
}

function analysed(dates: string[], dueAt?: string, extra: Partial<ScreenshotRecord> = {}) {
  return record({
    ...extra,
    analysis: {
      title: 'x',
      summary: 'x',
      category: 'events',
      confidence: 0.9,
      entities: { dates },
      tags: [],
      suggestedActions: dueAt ? [{ type: 'calendar', label: 'Add', dueAt }] : [],
    },
  });
}

test('a date becomes an all-day event and a time makes it an appointment', () => {
  const events = eventsFrom([analysed(['2026-02-03'], '2026-02-10T18:00:00')]);
  const byDay = groupByDay(events);

  assert.equal(byDay.get('2026-02-03')![0].at, undefined);
  assert.equal(byDay.get('2026-02-10')![0].at, Date.parse('2026-02-10T18:00:00'));
});

test('a day named twice is one event, kept at the time it was given', () => {
  const events = eventsFrom([analysed(['2026-02-10'], '2026-02-10T18:00:00')]);

  assert.equal(events.length, 1);
  assert.equal(events[0].at, Date.parse('2026-02-10T18:00:00'));
});

test('a day reads whole-day first, then by the clock', () => {
  const events = eventsFrom([
    analysed([], '2026-02-10T18:00:00', { id: 'late' }),
    analysed([], '2026-02-10T09:00:00', { id: 'early' }),
    analysed(['2026-02-10'], undefined, { id: 'allday' }),
  ]);

  assert.deepEqual(
    groupByDay(events)
      .get('2026-02-10')!
      .map((event) => event.recordId),
    ['allday', 'early', 'late']
  );
});

test('a title that is only the date gives way to what was read', () => {
  const found = analysed(['2026-02-03'], undefined, {
    title: '2026-02-03 18:00',
    summary: 'Dentist · 18:00',
  });

  assert.equal(eventsFrom([found])[0].label, 'Dentist');
});

test('a screenshot held back for privacy is never placed', () => {
  assert.equal(eventsFrom([analysed(['2026-02-03'], undefined, { status: 'withheld' })]).length, 0);
});
