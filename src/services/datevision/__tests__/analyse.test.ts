/**
 * Golden tests: row-level analysis must match ai_analyse.analyse_image run
 * over the same OCR rows (stub reader, see golden-analyse.json).
 * The Python crop-retry is replaced here by a stub that returns the agreed clock.
 */
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import { analyseRows, OcrRow } from '../analyse';

interface Case {
  name: string;
  context: boolean;
  rows: OcrRow[];
  result: Record<string, unknown>;
}
const golden: { width: number; reference: string; cases: Case[] } = JSON.parse(
  readFileSync(join(__dirname, 'golden-analyse.json'), 'utf8')
);

/** Drops fields that only record retry evidence, which the TS port does not carry. */
function strip(value: unknown): unknown {
  return JSON.parse(
    JSON.stringify(value, (key, v) => (key === 'ocr_retry' ? undefined : v)),
  );
}

for (const c of golden.cases) {
  test(`analyseRows matches Python: ${c.name} (context=${c.context})`, async () => {
    const actual = await analyseRows(c.rows, {
      imageWidth: golden.width,
      referenceIso: golden.reference,
      context: c.context,
      retryClock: async () => ({ clock: '08:35', evidence: [] }),
    });
    assert.deepEqual(strip(actual), strip(c.result));
  });
}
