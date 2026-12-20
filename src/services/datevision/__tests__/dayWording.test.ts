/** Ways people name a day, read on Saturday 2026-12-12 and on Thursday 2026-12-17. */
import { strict as assert } from 'node:assert';
import { test } from 'node:test';

import { localizeTitle } from '../../../localization/datetime';
import { toAnalysis } from '../../ai/datevisionAnalysis';
import { captureTimeOf } from '../../screenshots/captureTime';
import { analyseRows, type OcrRow } from '../analyse';
import { readChatContext } from '../chatContext';
import { rewriteDay } from '../dayWording';
import { normalize, resolve } from '../resolver';
import { shareDay } from '../shareDay';

// "|" separates lines of the same message.
const CASES: [text: string, onSaturday: string, onThursday: string][] = [
  ['امروز ساعت ۱۸:۰۰', '12-12', '12-17'],
  ['فردا ساعت ۱۸:۰۰', '12-13', '12-18'],
  ['پس فردا ساعت ۱۸:۰۰', '12-14', '12-19'],
  ['پس‌فردا ساعت ۱۸:۰۰', '12-14', '12-19'],
  ['پسفردا ساعت ۱۸:۰۰', '12-14', '12-19'],
  ['پس فردا، ساعت ۱۸:۰۰', '12-14', '12-19'],
  ['امشب ساعت ۲۰:۰۰', '12-12', '12-17'],
  ['فردا شب ساعت ۲۰:۰۰', '12-13', '12-18'],
  ['فرداشب ساعت ۲۰:۰۰', '12-13', '12-18'],
  ['چهارشنبه ساعت ۱۸:۰۰', '12-16', '12-23'],
  ['چهار شنبه ساعت ۱۸:۰۰', '12-16', '12-23'],
  ['چهار‌شنبه ساعت ۱۸:۰۰', '12-16', '12-23'],
  ['چارشنبه ساعت ۱۸:۰۰', '12-16', '12-23'],
  ['۴شنبه ساعت ۱۸:۰۰', '12-16', '12-23'],
  ['۴ شنبه ساعت ۱۸:۰۰', '12-16', '12-23'],
  ['یکشنبه ساعت ۱۸:۰۰', '12-13', '12-20'],
  ['یک شنبه ساعت ۱۸:۰۰', '12-13', '12-20'],
  ['دوشنبه ساعت ۱۸:۰۰', '12-14', '12-21'],
  ['سه شنبه ساعت ۱۸:۰۰', '12-15', '12-22'],
  ['سه‌شنبه ساعت ۱۸:۰۰', '12-15', '12-22'],
  ['سشنبه ساعت ۱۸:۰۰', '12-15', '12-22'],
  ['۳شنبه ساعت ۱۸:۰۰', '12-15', '12-22'],
  ['پنجشنبه ساعت ۱۸:۰۰', '12-17', '12-17'],
  ['پنج شنبه ساعت ۱۸:۰۰', '12-17', '12-17'],
  ['پنج‌شنبه ساعت ۱۸:۰۰', '12-17', '12-17'],
  ['۵شنبه ساعت ۱۸:۰۰', '12-17', '12-17'],
  ['جمعه ساعت ۱۸:۰۰', '12-18', '12-18'],
  ['شنبه ساعت ۱۸:۰۰', '12-12', '12-19'],
  ['شنبه هفته بعد ساعت ۱۸:۰۰', '12-19', '12-19'],
  ['چهارشنبه هفته بعد ساعت ۱۸:۰۰', '12-23', '12-23'],
  ['چهارشنبه هفته دیگه ساعت ۱۸:۰۰', '12-23', '12-23'],
  ['چهارشنبه هفته آینده ساعت ۱۸:۰۰', '12-23', '12-23'],
  ['هفته بعد ساعت ۱۸:۰۰', '12-19', '12-24'],
  ['دو روز دیگه ساعت ۱۸:۰۰', '12-14', '12-19'],
  ['۳ روز دیگه ساعت ۱۸:۰۰', '12-15', '12-20'],
  ['سه روز بعد ساعت ۱۸:۰۰', '12-15', '12-20'],
  ['یک هفته دیگه ساعت ۱۸:۰۰', '12-19', '12-24'],
  ['۲۵ آذر ساعت ۱۸:۰۰', '12-16', '12-16'],
  ['۲۵ ام آذر ساعت ۱۸:۰۰', '12-16', '12-16'],
  ['۲۵م آذر ساعت ۱۸:۰۰', '12-16', '12-16'],
  ['بیست و پنجم آذر ساعت ۱۸:۰۰', '12-16', '12-16'],
  ['چهارشنبه ۲۵ آذر ساعت ۱۸:۰۰', '12-16', '12-16'],
  ['۱۴۰۵/۹/۲۵ ساعت ۱۸:۰۰', '12-16', '12-16'],
  ['۹/۲۵ ساعت ۱۸:۰۰', '12-16', '12-16'],
  ['۲۵ دسامبر ساعت ۱۸:۰۰', '12-25', '12-25'],
  ['۲۹ ام ساعت ۱۸:۰۰', '12-20', '12-20'],
  ['today at 18:00', '12-12', '12-17'],
  ['tonight at 20:00', '12-12', '12-17'],
  ['tomorrow at 18:00', '12-13', '12-18'],
  ['tmrw at 18:00', '12-13', '12-18'],
  ['day after tomorrow at 18:00', '12-14', '12-19'],
  ['the day after tomorrow at 18:00', '12-14', '12-19'],
  ['Wednesday at 18:00', '12-16', '12-23'],
  ['on Wed at 18:00', '12-16', '12-23'],
  ['next Wednesday at 18:00', '12-23', '12-23'],
  ['in 3 days at 18:00', '12-15', '12-20'],
  ['Dec 25 at 18:00', '12-25', '12-25'],
  ['25th December at 18:00', '12-25', '12-25'],
  ['December 25th at 18:00', '12-25', '12-25'],
  ['۵ فروردین ساعت ۱۸:۰۰', '03-25', '03-25'],
// message split over two or three rows of one bubble
  ['پس فردا|ساعت ۱۸:۰۰ بیا', '12-14', '12-19'],
  ['چهارشنبه میریم سینما|ساعت ۱۸:۰۰', '12-16', '12-23'],
  ['ساعت ۱۸:۰۰ جلسه داریم|فردا', '12-13', '12-18'],
  ['چهارشنبه ۲۵ آذر|سالن اصلی|ساعت ۱۸:۰۰', '12-16', '12-16'],
];

async function dayOf(message: string, reference: string): Promise<string> {
  const texts = ['last seen recently', 'سلام 13:01 VV', ...message.split('|'), '16:20 VV'];
  const rows: OcrRow[] = texts.map((text, i) => {
    const y = i < 2 ? 100 + i * 200 : 500 + (i - 2) * 60;
    return [[[400, y], [1000, y], [1000, y + 45], [400, y + 45]], text, 0.9];
  });
  const chat = readChatContext(rows, 1080, reference);
  const result = await analyseRows(chat.rows, {
    imageWidth: 1080,
    referenceIso: reference,
    separators: chat.separator,
    rewrite: rewriteDay,
  });
  const due = toAnalysis(shareDay(result, chat.rows, chat.isChat), reference).suggestedActions[0]?.dueAt;
  if (!due) return 'none';
  const date = new Date(due);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

for (const [message, onSaturday, onThursday] of CASES) {
  test(`day of: ${message}`, async () => {
    assert.equal(await dayOf(message, '2026-12-12'), onSaturday);
    assert.equal(await dayOf(message, '2026-12-17'), onThursday);
  });
}

// Everyday text that only looks like a day.
for (const text of [
  'شبیه هم هستن', 'سینه پهلو', 'فردی اومد', 'قرار بود بیای', 'نمره 18/20 گرفتم', 'نسخه 2.5 رو نصب کن',
  'she sat down', 'the sun is out', 'you may call me', 'i decided to go', 'اول برو خونه', 'سه نفر بودیم',
  '95.6 mb apk', 'order 12345', 'دو تا بلیط گرفتم', 'از 1/2 لیوان شیر استفاده کن',
]) {
  test(`left alone: ${text}`, () => {
    assert.equal(rewriteDay(normalize(text), '2026-12-12'), normalize(text));
  });
}

test('capture time comes from EXIF or the file name', () => {
  const now = new Date(2026, 11, 20).getTime();
  const taken = new Date(2026, 11, 12, 19, 32, 19).getTime();
  assert.equal(captureTimeOf('Screenshot_20261212_193219_Telegram.jpg', null, now), taken);
  assert.equal(captureTimeOf('Screenshot 2026-12-12 at 19.32.19.png', null, now), taken);
  assert.equal(captureTimeOf('1000012345.jpg', { DateTimeOriginal: '2026:12:12 19:32:19' }, now), taken);
  assert.equal(captureTimeOf('1000012345.jpg', null, now), null);
  assert.equal(captureTimeOf('Screenshot_20301212_193219.jpg', null, now), null);
});

test('the minutes of a sent time are not a day of May', () => {
  for (const text of ['cache می 0:31', 'راهنما 09:35 می', 'ساعت 5 می بینمت']) {
    assert.doesNotMatch(rewriteDay(normalize(text), '2026-12-12'), /may/, text);
  }
  assert.match(rewriteDay(normalize('25 می ساعت 10'), '2026-12-12'), /2027-05-25/);
});

test('Farsi shows Persian dates, English keeps the title', () => {
  assert.equal(localizeTitle('2026-12-06 19:40', 'fa'), '۱۵ آذر ۱۴۰۵ - ۱۹:۴۰');
  assert.equal(localizeTitle('2026-03-21', 'fa'), '۱ فروردین ۱۴۰۵');
  assert.equal(localizeTitle('2026-12-06 19:40', 'en'), '2026-12-06 19:40');
  assert.equal(localizeTitle('Screenshot', 'fa'), 'Screenshot');
});

// Read on Saturday 2026-12-19, which is 28 Azar 1405.
const PERSIAN_WORDING: [text: string, date: string, time?: string][] = [
  ['فرداساعت ۷:۴۰', '2026-12-20', '19:40'],
  ['امروزساعت 6', '2026-12-19', '18:00'],
  ['فرداصبح ساعت ۷', '2026-12-20', '07:00'],
  ['فـــردا', '2026-12-20'],
  ['پسون فردا', '2026-12-21'],
  ['دیشب', '2026-12-18'],
  ['پریروز', '2026-12-17'],
  ['فردا ساعت ۷ و نیم', '2026-12-20', '19:30'],
  ['فردا ساعت ۷ و ربع', '2026-12-20', '19:15'],
  ['فردا ساعت یه ربع به ۸', '2026-12-20', '19:45'],
  ['شنبه‌ی آینده', '2026-12-26'],
  ['جمعه بعد از ظهر ساعت 5', '2026-12-25', '17:00'],
  ['آخر هفته', '2026-12-24'],
  ['اول هفته بعد', '2026-12-26'],
  ['آخر ماه', '2026-12-21'],
  ['اول ماه بعد', '2026-12-22'],
  ['دی ماه ۱۵', '2027-01-05'],
  ['۲۰ آذرماه', '2026-12-11'],
  ['روز ۲۵', '2027-01-15'],
  ['روز بیست و پنجم', '2027-01-15'],
  ['پنجم ماه بعد', '2026-12-26'],
];

test('Persian day wording', () => {
  for (const [text, date, time] of PERSIAN_WORDING) {
    const r = resolve(rewriteDay(normalize(text), '2026-12-19'), '2026-12-19');
    assert.equal(r.date, date, text);
    if (!time) continue;
    // A 12-hour clock comes back as hour and minute, still to be placed in the day.
    const [hour, minute] = time.split(':').map(Number);
    if (r.time) assert.equal(r.time, time, text);
    else assert.deepEqual([r.hour, r.minute], [hour % 12, minute], text);
  }
});
