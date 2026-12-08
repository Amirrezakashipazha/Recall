import assert from 'node:assert/strict';
import test from 'node:test';

import { encode, LABELS, MAX_LEN, spans, VOCAB } from '../../src/services/ai/datevision/vocab';

test('vocabulary mirrors datevision_v3/model.py', () => {
  // 0 padding, 1 unknown, then " " + ASCII 33..126 + U+0600..U+06FF.
  assert.equal(VOCAB[' '], 2);
  assert.equal(VOCAB['!'], 3);
  assert.equal(VOCAB['~'], 96);
  assert.equal(VOCAB['\u0600'], 97);
  assert.equal(VOCAB['\u06FF'], 97 + 0xff);
  assert.deepEqual(LABELS, ['O', 'B-DATE', 'I-DATE', 'B-TIME', 'I-TIME']);
});

test('encode pads to MAX_LEN with zeroes and maps unknown characters to 1', () => {
  const ids = encode('سلام 12:30');
  assert.equal(ids.length, MAX_LEN);
  assert.equal(ids[0], VOCAB['س']);
  assert.equal(ids[ids.length - 1], 0);

  // Emoji are outside the fixed vocabulary but still consume one code point.
  const withEmoji = encode('\u{1F381}');
  assert.equal(withEmoji[0], 1);
});

test('encode counts code points, not UTF-16 units', () => {
  const emoji = '😀'.repeat(3);
  const ids = encode(emoji);
  assert.equal(ids[0], 1);
  assert.equal(ids[3], 0);
});

test('spans closes a DATE span when a TIME begins', () => {
  const text = 'فردا ساعت ۹ صبح';
  // ف ر د ا · space · س ا ع ت · space · ۹ · space · ص ب ح  (15 code points)
  const tags = [
    1, 2, 2, 2, // فردا -> B-DATE, I-DATE x3
    0, 0, 0, 0, 0, 0, // " ساعت " -> O
    3, 4, 4, 4, 4, // "۹ صبح" -> B-TIME, I-TIME x4
  ];

  const result = spans(text, tags);
  assert.equal(result.length, 2);
  assert.equal(result[0].type, 'DATE');
  assert.equal(result[0].text, 'فردا');
  assert.equal(result[1].type, 'TIME');
  assert.equal(result[1].text, '۹ صبح');
});

test('an I- tag that does not continue the open span starts a new one', () => {
  const text = 'abcdef';
  const result = spans(text, [1, 0, 3, 4, 0, 0]);

  assert.equal(result.length, 2);
  assert.equal(result[0].text, 'a');
  assert.equal(result[1].text, 'cd');
});
