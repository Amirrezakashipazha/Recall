/**
 * Golden tests: every case's expected output was produced by the Python
 * datevision_v2 resolver (see datevision/tests and golden-resolve.json).
 */
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import { normalize, resolve } from '../resolver';

interface Golden {
  resolve: { text: string; reference: string; normalized: string; resolved: Record<string, unknown> }[];
}

const golden: Golden = JSON.parse(
  readFileSync(join(__dirname, 'golden-resolve.json'), 'utf8')
);

for (const c of golden.resolve) {
  test(`normalize matches Python: ${c.text}`, () => {
    assert.equal(normalize(c.text), c.normalized);
  });

  test(`resolve matches Python: ${c.text}`, () => {
    const actual = JSON.parse(JSON.stringify(resolve(c.text, c.reference)));
    assert.deepEqual(actual, c.resolved);
  });
}
