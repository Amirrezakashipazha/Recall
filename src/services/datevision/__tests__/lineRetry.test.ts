/** Lines that OCR got wrong at first, and the readings that correct them. */
import { strict as assert } from 'node:assert';
import { test } from 'node:test';

import { toAnalysis } from '../../ai/datevisionAnalysis';
import { analyseRows, type OcrRow } from '../analyse';
import { rewriteDay } from '../dayWording';
import { retryLines } from '../lineRetry';

const referenceIso = '2026-12-20';
const row = (text: string): OcrRow => [[[238, 1746], [1064, 1746], [1064, 1838], [238, 1838]], text, 0.6];

/** Answers each reading in turn and counts them. */
async function retry(text: string, ...texts: string[]) {
  let reads = 0;
  const [result] = await retryLines([row(text)], {
    width: 1080, height: 2340, referenceIso, isChat: true,
    reread: async () => [texts[reads++] ?? ''],
  });
  const read = await analyseRows([result], { imageWidth: 1080, referenceIso, rewrite: rewriteDay });
  const { dates, times } = toAnalysis(read, referenceIso).entities;
  return { text: result[1], reads, dates, times };
}

const GOOD = '13:22 edited ۲۸ ام بهمن ساعت ۵ بریم بیرون';

test('phone readings of "۲۸ ام بهمن ساعت ۵ بریم بیرون" are corrected', async () => {
  for (const bad of [
    '5/:00م 28 ام بهمن ساعت یت یرون',
    'edited 28 ام ssnds 1 مایت 5 بریم یرون',
    '28 ام ساعت 5 بریم یرون',
    'cc nels al ya',
  ]) {
    const { dates, times } = await retry(bad, GOOD, ':::13 ۲۸ ام بهمن سا', GOOD);
    assert.deepEqual([dates, times], [['2027-02-17'], ['17:00']], bad);
  }
});

test('the sent time of a bubble is never taken for the hour', async () => {
  const sent = '13:22 ۲۸ ام بهمن بریم بیرون';
  const { dates, times } = await retry('28 ام بهمن بریم بیرون', sent, sent, sent);
  assert.deepEqual([dates, times], [['2027-02-17'], []]);
});

test('a line read right stays, and two agreeing readings are enough', async () => {
  const text = '۲۸ ام بهمن ساعت ۵ بریم بیرون';
  const result = await retry(text, GOOD, GOOD, GOOD);
  assert.deepEqual([result.text, result.reads], [text, 2]);
});

test('readings that disagree change nothing', async () => {
  const text = 'فردا ساعت یت';
  assert.equal((await retry(text, 'فردا ساعت ۵', 'فردا ساعت ۸', 'فردا ساعت ۳')).text, text);
});

test('a failed reading or ordinary text changes nothing', async () => {
  const rows = [row('فردا ساعت یت')];
  const options = { width: 1080, height: 2340, referenceIso, isChat: true };
  assert.deepEqual(
    await retryLines(rows, { ...options, reread: async () => { throw new Error('no picture'); } }), rows
  );
  const plain = [row('سلام خوبی'), row('app-release-v25.apk')];
  const never = async () => assert.fail('should not be read again');
  assert.deepEqual(await retryLines(plain, { ...options, reread: never }), plain);
});
