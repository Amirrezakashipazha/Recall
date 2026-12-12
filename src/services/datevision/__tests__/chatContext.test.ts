import { strict as assert } from 'node:assert';
import { test } from 'node:test';

import { toAnalysis } from '../../ai/datevisionAnalysis';
import { analyseRows, type OcrRow } from '../analyse';
import { readChatContext } from '../chatContext';

const WIDTH = 1080;
const REFERENCE = '2026-12-12'; // a Saturday

const rowsOf = (texts: string[], centered: number[] = []): OcrRow[] =>
  texts.map((text, i) => {
    const [x0, x1] = centered.includes(i) ? [480, 600] : [400, 1040];
    const y = 200 + i * 100;
    return [[[x0, y], [x1, y], [x1, y + 40], [x0, y + 40]], text, 0.9];
  });

async function read(rows: OcrRow[]) {
  const chat = readChatContext(rows, WIDTH, REFERENCE);
  const result = await analyseRows(chat.rows, {
    imageWidth: WIDTH,
    referenceIso: REFERENCE,
    separators: chat.separator,
  });
  const analysis = toAnalysis(result);
  const due = analysis.suggestedActions[0]?.dueAt;
  return { chat, analysis, due: due ? new Date(due) : null };
}

const at = (day: number, hour: number, minute = 0) => new Date(2026, 11, day, hour, minute);

test('sent times in a chat are not events', async () => {
  const { due, analysis } = await read(
    rowsOf(['Saved Messages', '95.4 MB APK 14:12 W', '15:28 YW', '95.6 MB APK 17:46 W', 'مب 18:35', '© 19:32 امروز ساعت ۱۲ بریم باشگاه'])
  );
  assert.deepEqual(due, at(12, 12));
  assert.deepEqual(analysis.entities.times, ['12:00']);
});

test('a chat with nothing but sent times has no event', async () => {
  const { due } = await read(rowsOf(['last seen recently', 'hello 14:02 VV', 'thanks 14:10 VV', '14:30']));
  assert.equal(due, null);
});

test('an event clock survives next to its sent time', async () => {
  const { due } = await read(rowsOf(['Message', 'ok 13:10 VV', 'Meeting tomorrow at 17:00 13:15 VV', 'great 13:20']));
  assert.deepEqual(due, at(13, 17));
});

test('12-hour sent times are recognised, even with pm misread', async () => {
  const { due } = await read(rowsOf(['last seen recently', 'ok sounds good 3:23 pu vv', 'Meeting December 20 at 14:00 3:50 pm']));
  assert.deepEqual(due, at(20, 14));
});

test('a timetable keeps its clocks', async () => {
  const rows = rowsOf(['Conference agenda', '09:00 Registration', '10:00 Opening talk', '12:30 Lunch']);
  const { chat, analysis } = await read(rows);
  assert.equal(chat.isChat, false);
  assert.deepEqual(analysis.entities.times, ['09:00', '10:00', '12:30']);
});

test('a leading zero means a 24-hour clock', async () => {
  const { due } = await read(rowsOf(['Flight on December 24 at 06:40']));
  assert.deepEqual(due, at(24, 6, 40));
});

test('"tomorrow" under a "Yesterday" separator is today', async () => {
  const { due } = await read(rowsOf(['Message', 'Yesterday', 'tomorrow at 20:00 18:05 VV'], [1]));
  assert.deepEqual(due, at(12, 20));
});
