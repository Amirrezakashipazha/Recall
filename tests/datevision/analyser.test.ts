import assert from 'node:assert/strict';
import test from 'node:test';

import {
  agreedClock,
  analyseScreenshot,
  type AnalyseOptions,
  type Candidate,
  type RetryReading,
} from '../../src/services/ai/datevision/analyser';
import type { OcrRow } from '../../src/services/ai/datevision/patterns';

const WIDTH = 571;

/** OCR lines from `datevision-v3-auto/output/Screenshot 2026-12-05 144419.png.json`. */
const REAL_ROWS: OcrRow[] = [
  { text: '٤ آذر', box: { x0: 85, y0: 30, x1: 116, y1: 46 }, confidence: 0.9 },
  { text: 'پرداخت امن از طریق درگاه بانکی', box: { x0: 230, y0: 18, x1: 550, y1: 34 }, confidence: 0.8 },
  { text: '١٢ آذر', box: { x0: 80, y0: 288, x1: 113, y1: 303 }, confidence: 0.9 },
  { text: '22:39', box: { x0: 380, y0: 232, x1: 402, y1: 246 }, confidence: 0.9 },
  { text: '@rkhzz', box: { x0: 430, y0: 228, x1: 470, y1: 246 }, confidence: 0.9 },
  { text: 'ویرایش شده', box: { x0: 120, y0: 196, x1: 180, y1: 210 }, confidence: 0.7 },
  { text: '١٣ آذر', box: { x0: 79, y0: 388, x1: 114, y1: 404 }, confidence: 0.9 },
  { text: 'menubuilder cache after a deployment', box: { x0: 250, y0: 452, x1: 548, y1: 470 }, confidence: 0.8 },
  { text: '١٤ آذر', box: { x0: 80, y0: 655, x1: 114, y1: 671 }, confidence: 0.9 },
  { text: 'فردا ساعت F٠:٧ بريم كافه ؟', box: { x0: 359, y0: 702, x1: 520, y1: 719 }, confidence: 0.655 },
];

const RETRY_CLOCK: RetryReading[] = [
  { text: 'فردا ساعت ٧:٤٥ بريم كافه ؟', clocks: ['07:45'] },
  { text: 'فردا ساعت ٧:٤٥ بريم كافه ؟', clocks: ['07:45'] },
  { text: 'فردا ساعت ٧:٤٥ بريم كافه ؟', clocks: ['07:45'] },
];

function options(overrides: Partial<AnalyseOptions> = {}): AnalyseOptions {
  return {
    rows: REAL_ROWS,
    width: WIDTH,
    reference: new Date(2026, 11, 5),
    entities: async () => [],
    retryClocks: async () => RETRY_CLOCK,
    ...overrides,
  };
}

function primaryOf(result: Awaited<ReturnType<typeof analyseScreenshot>>): Candidate {
  assert.ok(result.primary, 'expected exactly one resolvable message');
  return result.primary;
}

test('V4 regression: chat separator anchors "فردا" and the retry recovers 07:45', async () => {
  const result = await analyseScreenshot(options());
  const primary = primaryOf(result);

  assert.equal(result.status, 'partial');
  assert.equal(primary.date, '2026-12-06');
  assert.equal(primary.day_of_week, 'Sunday');
  assert.equal(primary.calendar, 'jalali');
  assert.equal(primary.year, 1405);
  assert.equal(primary.month, 9);
  assert.equal(primary.day, 15);
  assert.equal(primary.time, null);
  assert.deepEqual(primary.time_candidates, ['07:45', '19:45']);
  assert.equal(primary.hour, 7);
  assert.equal(primary.minute, 45);
  assert.deepEqual(primary.issues, ['AM/PM unspecified']);
  assert.equal(primary.reference_source, 'chat_date_separator');
  assert.equal(primary.reference_date, '2026-12-05');
  assert.equal(primary.normalized_text, 'فردا ساعت 07:45 بریم کافه ؟');
  assert.equal(primary.raw_text, 'فردا ساعت F٠:٧ بريم كافه ؟');

  // Every repeated, aligned, short date in the left column is a separator.
  assert.deepEqual(
    result.chat_metadata.map((entry) => [entry.date, entry.raw_text]),
    [
      ['2026-11-25', '٤ آذر'],
      ['2026-12-03', '١٢ آذر'],
      ['2026-12-04', '١٣ آذر'],
      ['2026-12-05', '١٤ آذر'],
    ]
  );
  assert.deepEqual(primary.bbox, [
    [359, 702],
    [520, 702],
    [520, 719],
    [359, 719],
  ]);
});

test('a malformed clock without a retry keeps the date and reports ocr_time_unresolved', async () => {
  const result = await analyseScreenshot(options({ retryClocks: undefined }));
  const primary = primaryOf(result);

  assert.equal(result.status, 'partial');
  assert.equal(primary.date, '2026-12-06');
  assert.equal(primary.time, null);
  assert.equal(primary.hour, null);
  assert.equal(primary.minute, null);
  assert.deepEqual(primary.issues, ['ocr_time_unresolved']);
  assert.equal(primary.ocr_retry, undefined);
});

test('conflicting retry readings are never silently resolved', async () => {
  const result = await analyseScreenshot(
    options({
      retryClocks: async () => [
        { text: 'ساعت ٧:٤٥', clocks: ['07:45'] },
        { text: 'ساعت ٩:٤٥', clocks: ['09:45'] },
        { text: 'ساعت ٧:٤٥', clocks: ['07:45'] },
      ],
    })
  );
  const primary = primaryOf(result);

  assert.equal(primary.time, null);
  assert.deepEqual(primary.issues, ['ocr_time_unresolved']);
  assert.equal(result.status, 'partial');
});

test('the chat separator wins over the capture day for messages below it', async () => {
  const result = await analyseScreenshot(options({ reference: new Date(2026, 11, 10) }));
  const primary = primaryOf(result);

  assert.equal(primary.reference_source, 'chat_date_separator');
  assert.equal(primary.reference_date, '2026-12-05');
  assert.equal(primary.date, '2026-12-06');
});

test('device-only mode drops the separator context, so short dates become candidates', async () => {
  const result = await analyseScreenshot(
    options({ useContext: false, reference: new Date(2026, 11, 10) })
  );

  // V4 `--device-only` behaves the same: with no separators, "١٢ آذر" is an event.
  assert.equal(result.status, 'ambiguous');
  assert.deepEqual(result.chat_metadata, []);

  const message = result.candidates.find((candidate) => candidate.raw_text.includes('ساعت'));
  assert.ok(message, 'the message line should still resolve');
  assert.equal(message.reference_source, 'device_date');
  assert.equal(message.reference_date, '2026-12-10');
  assert.equal(message.date, '2026-12-11');
});

test('distinct messages stay ambiguous instead of being collapsed', async () => {
  const rows: OcrRow[] = [
    { text: 'فردا ساعت ۹ صبح جلسه', box: { x0: 100, y0: 40, x1: 400, y1: 60 }, confidence: 0.8 },
    { text: 'پنجشنبه ساعت ۵ عصر قرار', box: { x0: 100, y0: 200, x1: 400, y1: 220 }, confidence: 0.8 },
  ];

  const result = await analyseScreenshot(options({ rows, retryClocks: undefined }));

  assert.equal(result.status, 'ambiguous');
  assert.equal(result.primary, undefined);
  assert.equal(result.candidates.length, 2);
  assert.notEqual(result.candidates[0].date, result.candidates[1].date);
});

test('UI furniture and bare timestamps never become events', async () => {
  const rows: OcrRow[] = [
    { text: 'last seen at 12:49', box: { x0: 10, y0: 10, x1: 200, y1: 30 }, confidence: 0.9 },
    { text: '@raja1405', box: { x0: 10, y0: 50, x1: 200, y1: 70 }, confidence: 0.9 },
    { text: '22:34', box: { x0: 10, y0: 90, x1: 60, y1: 110 }, confidence: 0.9 },
    { text: 'Pinned Message #5', box: { x0: 10, y0: 130, x1: 200, y1: 150 }, confidence: 0.9 },
  ];

  const result = await analyseScreenshot(options({ rows, retryClocks: undefined }));

  assert.equal(result.status, 'not_found');
  assert.deepEqual(result.candidates, []);
});

test('an isolated short date is still a candidate, not a separator', async () => {
  const rows: OcrRow[] = [
    { text: '۱۲ آذر', box: { x0: 80, y0: 40, x1: 113, y1: 56 }, confidence: 0.9 },
    { text: 'میبینمت', box: { x0: 300, y0: 200, x1: 400, y1: 220 }, confidence: 0.8 },
  ];

  const result = await analyseScreenshot(options({ rows, retryClocks: undefined }));
  const primary = primaryOf(result);

  assert.equal(result.status, 'partial');
  assert.equal(primary.date, '2026-12-03');
  assert.deepEqual(result.chat_metadata, []);
});

test('agreedClock requires two matching readings when more than one exists', () => {
  assert.equal(agreedClock([{ text: 'x', clocks: ['07:45'] }]), '07:45');
  assert.equal(
    agreedClock([
      { text: 'x', clocks: ['07:45'] },
      { text: 'y', clocks: ['07:45'] },
    ]),
    '07:45'
  );
  assert.equal(
    agreedClock([
      { text: 'x', clocks: ['07:45'] },
      { text: 'y', clocks: ['09:45'] },
    ]),
    null
  );
  assert.equal(agreedClock([{ text: 'x', clocks: [] }, { text: 'y', clocks: ['07:45'] }]), null);
});

test('four-digit only lines do not create an event', async () => {
  const rows: OcrRow[] = [{ text: '1436', box: { x0: 10, y0: 10, x1: 60, y1: 30 }, confidence: 0.9 }];
  const result = await analyseScreenshot(options({ rows, retryClocks: undefined }));
  assert.equal(result.status, 'not_found');
});

test('retry evidence is attached when a clock is recovered', async () => {
  const result = await analyseScreenshot(options());
  assert.deepEqual(primaryOf(result).ocr_retry, RETRY_CLOCK);
});
