/** Golden tests: tokenizer and BIO span decoder must match datevision_v3/model.py. */
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import { CHARS, LABELS, MAX_LEN, encode, spans } from '../ner';

const golden = JSON.parse(readFileSync(join(__dirname, 'golden-ner.json'), 'utf8')) as {
  chars: string;
  labels: string[];
  max_len: number;
  ner: { text: string; tags: number[]; encoded: number[]; spans: unknown[] }[];
};

test('vocabulary matches the Python model', () => {
  assert.equal(CHARS, golden.chars);
  assert.deepEqual([...LABELS], golden.labels);
  assert.equal(MAX_LEN, golden.max_len);
});

for (const [i, c] of golden.ner.entries()) {
  test(`encode + spans match Python #${i}`, () => {
    assert.deepEqual(encode(c.text), c.encoded);
    assert.deepEqual(spans(c.text, c.tags), c.spans);
  });
}
