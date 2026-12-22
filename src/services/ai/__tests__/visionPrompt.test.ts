import assert from 'node:assert/strict';
import { test } from 'node:test';

import { SCREENSHOT_ANALYSIS_SCHEMA } from '../analysisSchema';
import { GEMINI_ANALYSIS_SCHEMA, SYSTEM_INSTRUCTION, buildUserPrompt } from '../visionPrompt';

/** Walks every node of a schema object, including through arrays. */
function walk(node: unknown, visit: (node: Record<string, unknown>) => void): void {
  if (Array.isArray(node)) {
    for (const entry of node) walk(entry, visit);
    return;
  }
  if (!node || typeof node !== 'object') return;
  visit(node as Record<string, unknown>);
  for (const value of Object.values(node)) walk(value, visit);
}

test('no additionalProperties survives into the Gemini schema', () => {
  // Gemini's responseSchema is OpenAPI 3.0 and rejects the whole request if it
  // sees one, which would only ever show up as a 400 from Metis.
  let found = 0;
  walk(SCREENSHOT_ANALYSIS_SCHEMA, (node) => {
    if ('additionalProperties' in node) found++;
  });
  assert.ok(found > 0, 'the source schema should have some to strip');

  walk(GEMINI_ANALYSIS_SCHEMA, (node) => {
    assert.ok(!('additionalProperties' in node), 'additionalProperties leaked through');
  });
});

test('the Gemini schema keeps every field the normalizer reads', () => {
  const properties = GEMINI_ANALYSIS_SCHEMA.properties as Record<string, unknown>;
  assert.deepEqual(Object.keys(properties).sort(), [
    'category',
    'confidence',
    'entities',
    'likelyIntent',
    'suggestedActions',
    'summary',
    'tags',
    'title',
  ]);

  const entities = (properties.entities as { properties: Record<string, unknown> }).properties;
  // Dates, times and places are the point of the whole prompt.
  for (const field of ['jalaliDates', 'dates', 'times', 'locations']) {
    assert.ok(field in entities, `entities.${field} is missing`);
  }

  assert.deepEqual(
    (GEMINI_ANALYSIS_SCHEMA as { required: string[] }).required,
    (SCREENSHOT_ANALYSIS_SCHEMA as unknown as { required: string[] }).required
  );
});

test('the model is made to find the date before it writes the title', () => {
  // Generation follows propertyOrdering, so anything listed before "entities"
  // is written blind. A title written blind describes the app the screenshot
  // came from instead of the appointment in it.
  const order = Object.keys(GEMINI_ANALYSIS_SCHEMA.properties as object);
  assert.ok(
    order.indexOf('entities') < order.indexOf('title'),
    'entities must be filled before title'
  );
  assert.ok(
    order.indexOf('entities') < order.indexOf('summary'),
    'entities must be filled before summary'
  );

  const entities = GEMINI_ANALYSIS_SCHEMA.properties.entities as { properties: object };
  const fields = Object.keys(entities.properties);
  assert.deepEqual(
    fields.slice(0, 4),
    ['jalaliDates', 'dates', 'times', 'locations'],
    'when and where are searched for first'
  );
  // The Persian date is settled before the Gregorian one, so the Gregorian is
  // derived from the day the model actually read rather than the reverse.
  assert.ok(fields.indexOf('jalaliDates') < fields.indexOf('dates'));
});

test('every object in the Gemini schema is given an explicit field order', () => {
  walk(GEMINI_ANALYSIS_SCHEMA, (node) => {
    if (node.type !== 'object' || !node.properties) return;
    assert.deepEqual(
      node.propertyOrdering,
      Object.keys(node.properties as object),
      'propertyOrdering should list exactly the object’s own fields'
    );
  });
});

test('the prompt pins the capture moment the model resolves dates against', () => {
  const prompt = buildUserPrompt({
    capturedDate: '2026-12-22',
    capturedTime: '14:05',
    capturedWeekday: 'Tuesday',
    capturedJalali: [1405, 10, 1],
    language: 'fa',
  });

  assert.match(prompt, /2026-12-22/);
  assert.match(prompt, /Tuesday/);
  assert.match(prompt, /14:05/);
  // A Jalali date with no year ("۲۸ بهمن") can only be resolved against today
  // on the same calendar.
  assert.match(prompt, /1405-10-01/);
  assert.match(prompt, /۱ دی ۱۴۰۵/);
  // Free text has to come back in the language the app is showing.
  assert.match(prompt, /Persian/);
});

test('the bare-day rule is worked out per capture date, not left to the model', () => {
  // ۱۵ ام, screenshotted on ۲ دی ۱۴۰۵, came back as ۱۵ بهمن: the 15th of دی
  // was more than a fortnight away. The standing instructions used to carry a
  // worked example built on the day number ۱۵, and at temperature 0 the model
  // copied its answer rather than applying its rule — so the two candidate
  // months are computed here instead, where no example can be copied.
  const prompt = buildUserPrompt({
    capturedDate: '2026-12-23',
    capturedTime: '00:07',
    capturedWeekday: 'Wednesday',
    capturedJalali: [1405, 10, 2],
    language: 'fa',
  });

  assert.match(prompt, /دی ۱۴۰۵ when that number is 2 or higher/);
  assert.match(prompt, /بهمن ۱۴۰۵ only when it is lower than 2/);
  // No day number the model could lift straight out of an example.
  assert.doesNotMatch(SYSTEM_INSTRUCTION, /۱۵ (?:دی|بهمن|آذر) ۱۴۰۵/);

  // The last month of the year rolls the year over with it.
  const esfand = buildUserPrompt({
    capturedDate: '2027-03-15',
    capturedTime: '09:00',
    capturedWeekday: 'Monday',
    capturedJalali: [1405, 12, 24],
    language: 'fa',
  });
  assert.match(esfand, /اسفند ۱۴۰۵ when that number is 24 or higher/);
  assert.match(esfand, /فروردین ۱۴۰۶ only when it is lower than 24/);
});

test('a month from another message cannot supply a missing one', () => {
  // The screenshot also held "۲۸ ام بهمن ساعت ۵ بریم بیرون" further up the
  // thread, and the reading of a bare "۱۵ ام" borrowed its month.
  assert.match(SYSTEM_INSTRUCTION, /does NOT supply the missing month/);
  assert.match(SYSTEM_INSTRUCTION, /never blend two of them into\s+one/);
});

test('the system instruction covers Jalali dates and the traps around them', () => {
  for (const expected of [/Jalali/i, /status bar/i, /chat/i, /entities\.locations/]) {
    assert.match(SYSTEM_INSTRUCTION, expected);
  }
});

test('a day number with no month is pinned to the capture month, or the next one', () => {
  // "۱۵ ام ساعت ۶ بریم سینما" came back as ۳۰ آذر: the model picked a month
  // nobody wrote. The rule has to name both halves — current month, and the
  // roll forward when the day has already gone past — and say that Persian
  // text counts Jalali months, not Gregorian ones.
  assert.match(SYSTEM_INSTRUCTION, /NO MONTH/);
  assert.match(SYSTEM_INSTRUCTION, /NEXT Jalali month/);
  assert.match(SYSTEM_INSTRUCTION, /never pick the later of the two/);
  // The title said ۳۰ آذر while the stored date was nine days off it.
  assert.match(SYSTEM_INSTRUCTION, /never let the two\s+disagree/);
});

test('the model is told to hand over the Persian date rather than convert it', () => {
  // A reading titled ۱۵ بهمن arrived with 2027-02-16 — ۲۷ بهمن — in
  // entities.dates. The model resolves the Persian day well and converts it
  // badly, so the conversion is taken off it entirely.
  assert.match(SYSTEM_INSTRUCTION, /entities\.jalaliDates/);
  assert.match(SYSTEM_INSTRUCTION, /DO NOT DO CALENDAR ARITHMETIC IN YOUR HEAD/);

  const entities = (
    GEMINI_ANALYSIS_SCHEMA.properties.entities as { properties: Record<string, unknown> }
  ).properties;
  assert.ok('jalaliDates' in entities, 'the schema has nowhere to put the Persian date');
});

test('the system instruction puts the date and time search before everything else', () => {
  const when = SYSTEM_INSTRUCTION.indexOf('STEP 1');
  const where = SYSTEM_INSTRUCTION.indexOf('STEP 2');
  const rest = SYSTEM_INSTRUCTION.indexOf('STEP 3');

  assert.ok(when > -1 && when < where && where < rest, 'the three passes are in order');
  assert.match(SYSTEM_INSTRUCTION, /entities\.dates/);
  // The complaint this ordering exists to fix: an appointment reported as a
  // tour of everything else on the screen.
  assert.match(SYSTEM_INSTRUCTION, /clutter/i);
});
