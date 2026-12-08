import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';

import { resolve } from '../../src/services/ai/datevision/resolver';

interface Case {
  text: string;
  reference: string;
  expected: Record<string, unknown>;
}

const cases: Case[] = JSON.parse(
  readFileSync(join(process.cwd(), 'tests', 'datevision', 'fixtures', 'resolver-parity.json'), 'utf8')
) as Case[];

function pick(source: Record<string, unknown>, keys: string[]): Record<string, unknown> {
  return Object.fromEntries(keys.map((key) => [key, source[key] ?? null]));
}

test('fixture covers a meaningful corpus', () => {
  assert.ok(cases.length > 500, `expected a large corpus, got ${String(cases.length)}`);
});

test('resolver matches the Python implementation case by case', () => {
  const failures: string[] = [];

  for (const { text, reference, expected } of cases) {
    const [year, month, day] = reference.split('-').map(Number);
    const actual = resolve(text, new Date(year, month - 1, day)) as unknown as Record<string, unknown>;
    const keys = Object.keys(expected);

    try {
      assert.deepEqual(pick(actual, keys), pick(expected, keys));
    } catch {
      failures.push(
        `«${text}» @ ${reference}\n  expected ${JSON.stringify(pick(expected, keys))}\n  actual   ${JSON.stringify(pick(actual, keys))}`
      );
    }
  }

  assert.equal(failures.length, 0, `${String(failures.length)} mismatches:\n${failures.slice(0, 12).join('\n')}`);
});
