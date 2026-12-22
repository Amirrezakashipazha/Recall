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
  for (const field of ['dates', 'times', 'locations']) {
    assert.ok(field in entities, `entities.${field} is missing`);
  }

  assert.deepEqual(
    (GEMINI_ANALYSIS_SCHEMA as { required: string[] }).required,
    (SCREENSHOT_ANALYSIS_SCHEMA as unknown as { required: string[] }).required
  );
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
    language: 'fa',
  });

  assert.match(prompt, /2026-12-22/);
  assert.match(prompt, /Tuesday/);
  assert.match(prompt, /14:05/);
  // Free text has to come back in the language the app is showing.
  assert.match(prompt, /Persian/);
});

test('the system instruction covers Jalali dates and the traps around them', () => {
  for (const expected of [/Jalali/i, /status bar/i, /chat/i, /entities\.locations/]) {
    assert.match(SYSTEM_INSTRUCTION, expected);
  }
});
