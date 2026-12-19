/* global __dirname */
/**
 * Writes train-ocr-data.txt: complete Persian sentences for `pnpm train`.
 *
 *   node scripts/make-train-data.js          60000 lines
 *   node scripts/make-train-data.js 200000   more
 */
const fs = require('fs');
const path = require('path');

const COUNT = Number(process.argv[2]) || 60000;

let seed = 1405;
const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const int = (min, max) => min + Math.floor(random() * (max - min + 1));
const pick = (list) => list[int(0, list.length - 1)];
const list = (text) => text.split('|');
const fa = (value) => String(value).replace(/\d/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[d]);
const two = (n) => String(n).padStart(2, '0');

const MONTHS = list('فروردین|اردیبهشت|خرداد|تیر|مرداد|شهریور|مهر|آبان|آذر|دی|بهمن|اسفند');
const WEEKDAYS = list('شنبه|یکشنبه|دوشنبه|سه‌شنبه|سه شنبه|چهارشنبه|پنج‌شنبه|پنجشنبه|جمعه');
const RELATIVE = list('امروز|فردا|پس فردا|پسفردا|امشب|فردا شب|فرداشب|فردا صبح|فردا ظهر|فردا عصر|امروز عصر|دیشب|دیروز|پریروز');
const LATER = list('آخر هفته|اول هفته|هفته بعد|هفته دیگه|هفته آینده|ماه بعد|ماه دیگه|اول ماه|آخر ماه|آخر هفته بعد');
const PEOPLE = list('علی|رضا|محمد|حسین|مهدی|امیر|سعید|حمید|آرش|کیان|مریم|زهرا|فاطمه|نگار|سارا|نیلوفر|الهام|مینا|پریسا|شیرین|مامان|بابا|داداش|آبجی|خاله|عمو|دایی|عمه|استاد|مدیر|دکتر|مهندس احمدی|خانم رضایی|آقای کریمی|بچه‌ها|همکارها');
const PLACES = list('کافه|رستوران|سینما|پارک|باشگاه|استخر|دانشگاه|مدرسه|شرکت|دفتر|مطب|بیمارستان|داروخانه|بانک|فروشگاه|بازار|کتابخانه|فرودگاه|ایستگاه مترو|ترمینال|خونه ما|خونه مادربزرگ|میدان ونک|میدان آزادی|خیابان ولیعصر|پارک ملت|تجریش|انقلاب|تئاتر شهر|نمایشگاه|تالار|مسجد|آرایشگاه|تعمیرگاه');
const EVENTS = list('جلسه|قرار|کلاس|امتحان|مصاحبه|پرواز|تولد|عروسی|عقد|مهمونی|شام|ناهار|صبحانه|دورهمی|کنسرت|مسابقه|تمرین|کارگاه|همایش|سمینار|وبینار|نوبت دکتر|دندانپزشکی|آزمایش|واکسن|دفاع پایان‌نامه|تحویل پروژه|تماس تصویری|اسباب‌کشی|سفر');
const THINGS = list('گزارش|فاکتور|قرارداد|مدارک|شناسنامه|کارت ملی|گواهینامه|بلیط|کلید|لپ‌تاپ|شارژر|کتاب|جزوه|دارو|کیک|گل|کادو|میوه|نان|شیر|پول|چک|قبض|فرم ثبت نام|عکس پرسنلی|نمونه کار|رزومه|اسلایدها|فایل پروژه');
const CLOSERS = list('||||؟|.|!| لطفا| حتما| خبرم کن| یادت نره| باشه؟| خوبه؟| اگه تونستی| منتظرم| مرسی| ممنون');

const clock = () => fa(`${random() < 0.5 ? int(0, 23) : two(int(0, 23))}:${two(int(0, 59))}`);
const time = () =>
  pick([
    () => `ساعت ${clock()}`,
    () => `ساعت ${fa(int(1, 12))}`,
    () => `ساعت ${fa(int(1, 12))} ${pick(list('صبح|ظهر|عصر|شب|بعد از ظهر'))}`,
    () => `ساعت ${fa(int(1, 12))} و ${pick(list('نیم|ربع'))}`,
    () => `ساعت یه ربع به ${fa(int(1, 12))}`,
    () => clock(),
  ])();
const date = () => {
  const month = int(1, 12);
  const day = int(1, month <= 6 ? 31 : month <= 11 ? 30 : 29);
  return fa(
    pick([
      `${day} ${MONTHS[month - 1]}`,
      `${day} ${MONTHS[month - 1]} ${int(1403, 1408)}`,
      `${day} ${MONTHS[month - 1]} ماه`,
      `${day}ام ${MONTHS[month - 1]}`,
      `${int(1403, 1408)}/${two(month)}/${two(day)}`,
      `${month}/${day}`,
      `${pick(WEEKDAYS)} ${day} ${MONTHS[month - 1]}`,
    ])
  );
};
const day = () =>
  pick([
    () => pick(RELATIVE),
    () => pick(WEEKDAYS),
    () => date(),
    () => pick(LATER),
    () => `${fa(int(2, 30))} روز دیگه`,
    () => `${pick(WEEKDAYS)} ${pick(list('آینده|بعد|هفته بعد|این هفته|شب|صبح|عصر'))}`,
  ])();

const SENTENCES = [
  () => `${day()} ${time()} بریم ${pick(PLACES)}`,
  () => `${day()} ${time()} ${pick(PLACES)} می‌بینمت`,
  () => `${day()} ${time()} جلوی ${pick(PLACES)} منتظرم`,
  () => `${pick(EVENTS)} ${day()} ${time()} در ${pick(PLACES)}`,
  () => `${pick(EVENTS)} ${pick(PEOPLE)} ${day()} ${time()}`,
  () => `${pick(EVENTS)} افتاد به ${day()} ${time()}`,
  () => `${pick(EVENTS)} ${day()} لغو شد`,
  () => `${pick(PEOPLE)} ${day()} ${time()} میاد ${pick(PLACES)}`,
  () => `${day()} ${pick(THINGS)} رو برای ${pick(PEOPLE)} ببر`,
  () => `${pick(THINGS)} رو تا ${day()} ${pick(list('بفرست|تحویل بده|بیار|آماده کن|پرداخت کن'))}`,
  () => `${pick(PEOPLE)} گفت ${day()} ${time()} زنگ می‌زنه`,
  () => `${pick(PEOPLE)} جان ${day()} وقت داری`,
  () => `${day()} از ${time()} تا ${time()} ${pick(PLACES)} هستم`,
  () => `یادآوری ${pick(EVENTS)} ${day()} ${time()}`,
  () => `نوبت شما ${date()} ${time()} ثبت شد`,
  () => `مهلت ${pick(list('ثبت نام|پرداخت|تحویل|ارسال مدارک'))} تا ${date()}`,
  () => `از ${date()} تا ${date()} ${pick(PLACES)} تعطیل است`,
  () => `من ${day()} ${pick(PLACES)} نیستم، ${day()} میام`,
  () => `${clock()} ${pick(PEOPLE)} رسیدی ${pick(PLACES)}`,
];

const lines = new Set();
while (lines.size < COUNT) lines.add(`${pick(SENTENCES)()}${pick(CLOSERS)}`);
const header = '# Made by make-train-data.js. Change that file, not this one.';
fs.writeFileSync(path.join(__dirname, 'train-ocr-data.txt'), `${header}\n${[...lines].join('\n')}\n`);
console.log(`${lines.size} lines written to scripts/train-ocr-data.txt`);
