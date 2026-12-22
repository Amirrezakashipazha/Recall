import assert from 'node:assert/strict';
import { test } from 'node:test';

import { normalizeAnalysis } from '../analysisSchema';
import { applyJalaliDates, gregorianOfJalali } from '../jalaliDates';

test('a Jalali date is converted with the app’s own table', () => {
  assert.equal(gregorianOfJalali('1405-11-15'), '2027-02-04');
  assert.equal(gregorianOfJalali('1405-10-15'), '2027-01-05');
  assert.equal(gregorianOfJalali('1405-1-1'), '2026-03-21');
});

test('anything that is not a Jalali date moves nothing', () => {
  for (const value of ['', '  ', '2027-02-04', 'next week', '1405/11/15', '1405-13-01', '1405-11-31']) {
    assert.equal(gregorianOfJalali(value), undefined, `"${value}" should not convert`);
  }
});

test('the model’s own conversion is replaced, and dueAt follows the date', () => {
  // The reading that prompted this: "۱۵ ام ساعت ۶ بریم سینما" resolved to
  // ۱۵ بهمن ۱۴۰۵, which Gemini converted to 2027-02-16 — ۲۷ بهمن, twelve days
  // past the day its own title named.
  const { dates, actions } = applyJalaliDates(
    ['2027-02-16'],
    ['1405-11-15'],
    [{ type: 'calendar', label: 'افزودن به تقویم', dueAt: '2027-02-16T18:00:00' }]
  );

  assert.deepEqual(dates, ['2027-02-04']);
  assert.equal(actions[0].dueAt, '2027-02-04T18:00:00');
});

test('a dueAt the reading no longer contains is pulled back onto the date', () => {
  // The same mis-conversion seen from the other side: `dueAt` written from the
  // model's arithmetic rather than from the date it reported.
  const { actions } = applyJalaliDates(
    ['2027-02-16'],
    ['1405-11-15'],
    [{ type: 'calendar', label: 'Add to calendar', dueAt: '2027-02-17T18:00:00' }]
  );

  assert.equal(actions[0].dueAt, '2027-02-04T18:00:00');
});

test('dates the screenshot wrote in Gregorian are left where they are', () => {
  const { dates, actions } = applyJalaliDates(
    ['2027-03-01', '2027-02-16'],
    ['', '1405-11-15'],
    [{ type: 'reminder', label: 'Remind me', dueAt: '2027-03-01T09:00:00' }]
  );

  assert.deepEqual(dates, ['2027-03-01', '2027-02-04']);
  // A non-calendar action on an untouched day keeps its own time.
  assert.equal(actions[0].dueAt, '2027-03-01T09:00:00');
});

test('an analysis with no Jalali reading passes through untouched', () => {
  // Every on-phone reading: DateVision converts with this same table, so there
  // is nothing to correct and nothing may be moved.
  const dates = ['2027-02-16'];
  const actions = [{ type: 'calendar' as const, label: 'Add', dueAt: '2027-01-01T10:00:00' }];

  const result = applyJalaliDates(dates, [], actions);
  assert.equal(result.dates, dates);
  assert.equal(result.actions, actions);
});

test('normalizeAnalysis converts the date before anything is stored', () => {
  const analysis = normalizeAnalysis(
    {
      title: 'سینما در ۱۵ بهمن ساعت 18:00',
      summary: 'قرار سینما در تاریخ ۱۵ بهمن ۱۴۰۵ ساعت ۱۸:۰۰.',
      category: 'event',
      confidence: 0.9,
      entities: {
        jalaliDates: ['1405-11-15'],
        dates: ['2027-02-16'],
        times: ['18:00'],
      },
      suggestedActions: [
        { type: 'calendar', label: 'افزودن به تقویم', dueAt: '2027-02-16T18:00:00' },
      ],
    },
    'gemini'
  );

  assert.deepEqual(analysis.entities.dates, ['2027-02-04']);
  assert.equal(analysis.suggestedActions[0].dueAt, '2027-02-04T18:00:00');
  // jalaliDates is a transport field, not something the library keeps.
  assert.ok(!('jalaliDates' in analysis.entities));
});

test('the Jalali and Gregorian arrays stay paired when one has a gap', () => {
  // `clean()` drops empty strings everywhere else; here they are the pairing.
  const analysis = normalizeAnalysis(
    {
      category: 'event',
      entities: {
        jalaliDates: ['', '1405-11-15'],
        dates: ['2027-01-01', '2027-02-16'],
      },
      suggestedActions: [],
    },
    'gemini'
  );

  assert.deepEqual(analysis.entities.dates, ['2027-01-01', '2027-02-04']);
});
