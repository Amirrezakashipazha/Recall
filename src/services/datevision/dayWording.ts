/**
 * Everyday ways to name a day, rewritten into the few forms resolve() knows.
 *
 * resolve() is a tested port of the Python and stays as it is. This runs on the
 * normalized text just before it, and knows the day the message was written.
 */
import { daysToIso, isoToDays, jalaliToGregorian, pyMod, weekday } from './calendar';
import { EN_MONTHS, MONTHS, NUMBERS, parts, resolve, WEEKDAYS } from './resolver';

const START = '(?<![\\p{L}\\p{N}_])';
const END = '(?![\\p{L}\\p{N}_])';
const word = (pattern: string, flags = 'gu') => new RegExp(`${START}(?:${pattern})${END}`, flags);

const EN_DAYS = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'];

/** Letters that differ only by dots, which is what OCR gets wrong. */
const DOTS: [RegExp, string][] = [
  [/[فق]/g, 'ف'],
  [/[دذ]/g, 'د'],
  [/[بپتثنی]/g, 'ب'],
  [/[جچحخ]/g, 'ح'],
  [/[سش]/g, 'س'],
  [/[رزژ]/g, 'ر'],
];
const undotted = (s: string) => DOTS.reduce((out, [from, to]) => out.replace(from, to), s);

/** Long enough that no other common word differs only by dots. */
const REPAIRABLE = new Map(
  [
    'فردا', 'پسفردا', 'امروز', 'دیروز', 'یکشنبه', 'دوشنبه', 'چهارشنبه', 'پنجشنبه',
    'فروردین', 'اردیبهشت', 'شهریور', 'اسفند',
  ].map((w) => [undotted(w), w])
);

const GREGORIAN_IN_PERSIAN: [string, number][] = [
  ['ژانویه', 0], ['فوریه', 1], ['مارس', 2], ['آوریل', 3], ['مه', 4], ['می', 4], ['ژوئن', 5],
  ['ژوئیه', 6], ['جولای', 6], ['اوت', 7], ['آگوست', 7], ['سپتامبر', 8], ['اکتبر', 9],
  ['نوامبر', 10], ['دسامبر', 11],
];

const ORDINALS = 'یکم دوم سوم چهارم پنجم ششم هفتم هشتم نهم دهم یازدهم دوازدهم سیزدهم چهاردهم پانزدهم شانزدهم هفدهم هجدهم نوزدهم بیستم'.split(' ');
const ORDINAL_DAY = new Map<string, number>([['اول', 1], ...ORDINALS.map((w, i): [string, number] => [w, i + 1])]);
for (let i = 1; i <= 9; i++) ORDINAL_DAY.set(`بیست و ${ORDINALS[i - 1]}`, 20 + i);
ORDINAL_DAY.set('سی ام', 30).set('سی و یکم', 31);

const alternatives = (words: Iterable<string>) => [...words].sort((a, b) => b.length - a.length).join('|');
const MONTH = alternatives([...MONTHS, ...EN_MONTHS]);
const NUMBER = `\\d{1,2}|${alternatives(Object.keys(NUMBERS))}`;
const toNumber = (s: string) => (/^\d+$/.test(s) ? Number(s) : NUMBERS[s]);

const WEEKDAY = alternatives([...WEEKDAYS, ...EN_DAYS]);
const WEEKDAY_INDEX = (name: string) =>
  WEEKDAYS.includes(name) ? WEEKDAYS.indexOf(name) : EN_DAYS.indexOf(name);

/** After a number, these make it an amount or a day of the month, not an hour. */
const COUNTED = [
  'ا?م', 'تا', 'تایی', 'نفر', 'نفره', 'نفری', 'عدد', 'دونه', 'دانه', 'بار', 'دفعه', 'مورد', 'درصد', 'سال', 'ساله', 'سالگی',
  'ثانیه', 'دقیقه', 'ساعت', 'ساعته', 'روز', 'روزه', 'شب', 'هفته', 'ماه', 'ماهه', 'شنبه',
  'تومان', 'تومن', 'ریال', 'هزار', 'میلیون', 'میلیارد', 'دلار', 'کیلو', 'کیلومتر', 'گرم', 'متر', 'لیتر',
  'قسمت', 'فصل', 'صفحه', 'واحد', 'جلد', 'بسته', 'جفت', 'پیام', 'فایل', 'عکس',
].join('|');
/** "3 جلسه داریم" counts meetings, "9 جلسه داریم" is more likely at nine. */
const COUNTED_WHEN_FEW = 'جلسه|کلاس|قرار|امتحان|بازی|سانس|پرواز|نوبت|کار';

/**
 * "امروز 9 بریم", "فردا شب حدود 8", "19ام 10 صبح": the bare number after a day
 * is the hour. After a weekday, numbers above 12 are more likely a date.
 */
function nameHour(s: string): string {
  const lead = '(?: (?:صبح|ظهر|عصر|شب|بعد از ظهر))?(?: (?:از|تا|حدود|حدودا|حدودای|طرفای|سر|راس|رأس|برای|واسه))?';
  const end = `(?![\\p{L}\\p{N}_]|[:/.-]\\d| (?:${COUNTED}|${MONTH})${END})`;
  const spoken = 'پنج|شش|هفت|هشت|ده|یازده|دوازده';
  const after = (day: string, hours: string) =>
    new RegExp(`(${START}(?:${day})${lead}) ((?:${hours}|${spoken})${end})(?! (?:${COUNTED_WHEN_FEW})${END})`, 'gu');
  const few = (day: string) =>
    new RegExp(`(${START}(?:${day})${lead}) ((?:[6-9]|1[0-2])${end})(?= (?:${COUNTED_WHEN_FEW})${END})`, 'gu');

  const exactDay = `پس فردا|فردا|امروز|دیروز|\\d{1,2} ?ا?م|\\d{1,2} (?:${MONTHS.join('|')})`;
  return s
    .replace(after(exactDay, '2[0-3]|1\\d|[1-9]'), '$1 ساعت $2')
    .replace(after(WEEKDAYS.join('|'), '1[0-2]|[1-9]'), '$1 ساعت $2')
    .replace(few(`${exactDay}|${WEEKDAYS.join('|')}`), '$1 ساعت $2');
}

/** Spelling only: same meaning, in the form resolve() expects. */
function canonical(text: string): string {
  let s = text
    .split(' ')
    .map((token) => token.replace(/\p{L}+/u, (w) => REPAIRABLE.get(undotted(w)) ?? w))
    .join(' ');

  s = s
    // Stretched letters and words typed together: "فـــردا", "فرداا", "فرداساعت".
    .replace(/ـ/g, '')
    .replace(word('ساغع?ت'), 'ساعت')
    .replace(word('(فردا|دیروز)ا+'), '$1')
    .replace(word('(فردا|امروز|دیروز)(ساعت|صبح|ظهر|عصر)'), '$1 $2')
    .replace(word('پسون ?فردا|پسین ?فردا'), 'پس فردا')
    .replace(word('دیشب'), 'دیروز شب')
    // "4شنبه", "چارشنبه", "سشنبه"
    .replace(word('(?:یک|1)\\s*شنبه'), 'یکشنبه')
    .replace(word('(?:دو|2)\\s*شنبه'), 'دوشنبه')
    .replace(word('(?:سه|س|3)\\s*شنبه'), 'سه شنبه')
    .replace(word('(?:چهار|چار|4)\\s*شنبه'), 'چهارشنبه')
    .replace(word('(?:پنج|پن|5)\\s*شنبه'), 'پنجشنبه')
    .replace(word('پس\\s*فردا'), 'پس فردا')
    .replace(word('(پس فردا|فردا|یکشنبه|دوشنبه|سه شنبه|چهارشنبه|پنجشنبه|شنبه|جمعه)شب'), '$1 شب')
    .replace(word('امشب'), 'امروز شب')
    .replace(word('tonight'), 'today evening')
    .replace(word('tmrw|tmr|tomorow|tommorow|tommorrow|tomorrrow'), 'tomorrow')
    .replace(word('(هفته|ماه|سال) (?:دیگه|دیگر|ی? ?بعدی)'), '$1 بعد')
    .replace(word('همین (هفته|ماه)'), 'این $1')
    // "آذرماه", "دی ماه 15"
    .replace(new RegExp(`${START}(${MONTHS.join('|')}) ?ماه (\\d{1,2})(?![\\d:])`, 'gu'), '$2 $1')
    .replace(word(`(${MONTHS.join('|')}) ?ماه(?! (?:بعد|قبل|گذشته|آینده))`), '$1')
    .replace(/^.*$/s, nameHour)
    // "ساعت 7 و نیم", "ساعت یه ربع به 8"
    .replace(
      word(`ساعت (${NUMBER}) و (نیم|ربع)`),
      (_m, hour: string, part: string) => `ساعت ${toNumber(hour)}:${part === 'نیم' ? '30' : '15'}`
    )
    .replace(word(`ساعت (?:(?:یه|یک|1) )?ربع (?:به|مانده به) (${NUMBER})`), (_m, hour: string) => {
      const before = toNumber(hour) - 1;
      return `ساعت ${before || 12}:45`;
    });

  // "روز بیست و پنجم", "پنجم ماه". Low ordinals after "روز" count days of a trip.
  s = s
    .replace(word(`روز (${alternatives(ORDINAL_DAY.keys())})`), (m, ordinal: string) =>
      ORDINAL_DAY.get(ordinal)! > 10 ? `روز ${ORDINAL_DAY.get(ordinal)}` : m
    )
    .replace(
      word(`(?:روز )?(${alternatives([...ORDINAL_DAY.keys()].filter((w) => w !== 'اول'))}) (?:این )?ماه`),
      (_m, ordinal: string) => `روز ${ORDINAL_DAY.get(ordinal)} ماه`
    )
    .replace(word('(روز \\d{1,2}) ماه(?! (?:بعد|قبل|گذشته|آینده))'), '$1');

  // "on Wed", "Wed at 6", but not "she sat down".
  EN_DAYS.forEach((day) => {
    const short = day === 'tuesday' ? 'tues?' : day === 'thursday' ? 'thu(?:rs?)?' : day.slice(0, 3);
    s = s
      .replace(new RegExp(`${START}(on|this|next|last) ${short}${END}`, 'gu'), `$1 ${day}`)
      .replace(new RegExp(`${START}${short}(?=,? (?:at |\\d))`, 'gu'), day);
  });

  // Month names next to a day number.
  EN_MONTHS.forEach((month) => {
    const short = month === 'september' ? 'sept?' : month.slice(0, 3);
    s = s
      .replace(new RegExp(`${START}${short}\\.?(?= \\d)`, 'gu'), month)
      .replace(new RegExp(`(?<=\\d(?:st|nd|rd|th)? )${short}${END}`, 'gu'), month);
  });
  for (const [name, index] of GREGORIAN_IN_PERSIAN) {
    // The minutes of a clock ("0:31 می") are not a day number. "می" also starts
    // Persian verbs ("5 می بینمت"), so it is May only where no verb can follow.
    const next = name === 'می' ? '(?=$| \\d| ساعت| ماه|[،,.!؟?)])' : END;
    s = s.replace(new RegExp(`(?<=(?<![\\d:.])\\d{1,2}(?: ?ا?م)? )${name}${next}`, 'gu'), EN_MONTHS[index]);
  }

  return s
    .replace(
      new RegExp(`${START}(${alternatives(ORDINAL_DAY.keys())})(?= (?:${MONTH})${END})`, 'gu'),
      (_m, ordinal: string) => String(ORDINAL_DAY.get(ordinal))
    )
    .replace(new RegExp(`${START}(\\d{1,2}) ?(?:ا?م|st|nd|rd|th)(?: of)?(?= (?:${MONTH})${END})`, 'gu'), '$1')
    .replace(new RegExp(`(?<=${START}(?:${MONTH}) )(\\d{1,2})(?:st|nd|rd|th)${END}`, 'gu'), '$1');
}

const HAS_MONTH_DAY = new RegExp(`${START}(?:\\d{1,2} (?:${MONTH})|(?:${EN_MONTHS.join('|')}) \\d{1,2})${END}`, 'u');
const HAS_YEAR = word('\\d{4}', 'u');
const HAS_WEEK = word('هفته|week', 'u');
const IS_PAST = word('قبل|گذشته|پیش|last|دیروز|yesterday', 'u');

/** Half a year: past this, "5 فروردین" means the coming one. */
const FAR_PAST = 180;

/** Rewrites `text` (already normalized) so resolve() lands on the day it means. */
export function rewriteDay(text: string, referenceIso: string): string {
  let s = canonical(text);
  const reference = isoToDays(referenceIso);
  const iso = (days: number) => ` ${daysToIso(days)} `;
  const tidy = (out: string) => out.trim().replace(/\s+/g, ' ');

  // Counted days: "3 روز دیگه", "in two weeks".
  const counted =
    new RegExp(`${START}(${NUMBER}) (روز|هفته) (?:ی )?(?:دیگه|دیگر|بعد|آینده)${END}`, 'u').exec(s) ??
    new RegExp(`${START}in (${NUMBER}|a) (day|week)s?${END}`, 'u').exec(s) ??
    new RegExp(`${START}(${NUMBER}|a) (day|week)s? (?:later|from now)${END}`, 'u').exec(s);
  if (counted) {
    const amount = counted[1] === 'a' ? 1 : toNumber(counted[1]);
    const days = amount * (counted[2] === 'هفته' || counted[2] === 'week' ? 7 : 1);
    return tidy(s.replace(counted[0], iso(reference + days)));
  }

  if (word('پریروز', 'u').test(s)) return tidy(s.replace('پریروز', iso(reference - 2)));

  // "آخر هفته" is Thursday, the start of the weekend; "اول هفته" is Saturday.
  const ofWeek = word('(اول|آخر) هفته(?: (بعد|آینده))?', 'u').exec(s);
  if (ofWeek) {
    const start = reference - pyMod(weekday(reference) - 5, 7);
    let day = start + (ofWeek[1] === 'اول' ? 0 : 5);
    if (ofWeek[2]) day += 7;
    else if (ofWeek[1] === 'اول' && day < reference) day += 7;
    else if (day < reference) day = reference;
    return tidy(s.replace(ofWeek[0], iso(day)));
  }

  // "اول ماه", "آخر ماه بعد": the first or last day of a Persian month.
  const ofEnd = word(`(اول|آخر) (?:این )?ماه( (?:بعد|آینده))?(?! (?:${MONTHS.join('|')}))`, 'u').exec(s);
  if (ofEnd) {
    const [year, month, day] = parts(reference, 'jalali');
    const firstOf = (ahead: number) =>
      jalaliToGregorian(year + Math.floor((month - 1 + ahead) / 12), pyMod(month - 1 + ahead, 12) + 1, 1);
    const later = ofEnd[2] ? 1 : 0;
    const date =
      ofEnd[1] === 'آخر' ? firstOf(1 + later) - 1 : firstOf(later || (day === 1 ? 0 : 1));
    return tidy(s.replace(ofEnd[0], iso(date)));
  }

  if (HAS_MONTH_DAY.test(s)) {
    if (HAS_YEAR.test(s)) return s;
    const { date } = resolve(s, referenceIso);
    if (!date || reference - isoToDays(date) <= FAR_PAST || IS_PAST.test(s)) return s;
    const next = resolve(`${s} سال بعد`, referenceIso).date;
    const named = HAS_MONTH_DAY.exec(s);
    return next && named ? tidy(s.replace(named[0], iso(isoToDays(next)))) : s;
  }
  if (/\d{4}[-/]\d{1,2}[-/]\d{1,2}/.test(s)) return s;

  // "9/25" is month/day in a Persian text that is clearly about a date.
  const numeric = /(?<![\d/.])(\d{1,2})\/(\d{1,2})(?![\d/.])/.exec(s);
  if (numeric && word(`ساعت|تاریخ|مورخ|روز|${WEEKDAYS.join('|')}`, 'u').test(s)) {
    const [a, b] = [Number(numeric[1]), Number(numeric[2])];
    const [month, day] = a > 12 ? [b, a] : [a, b];
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return rewriteDay(s.replace(numeric[0], `${day} ${MONTHS[month - 1]}`), referenceIso);
    }
  }

  // "29ام": this month, or the next one once it has passed.
  const ofMonth =
    new RegExp(`${START}(\\d{1,2}) ?ا?م${END}`, 'u').exec(s) ??
    (IS_PAST.test(s) ? null : new RegExp(`${START}روز (\\d{1,2})(?![\\d:]| ماه)`, 'u').exec(s));
  if (ofMonth && Number(ofMonth[1]) >= 1 && Number(ofMonth[1]) <= 31) {
    const here = resolve(`روز ${ofMonth[1]}`, referenceIso).date;
    const date = here && here >= referenceIso ? here : resolve(`روز ${ofMonth[1]} ماه بعد`, referenceIso).date;
    if (date) return tidy(s.replace(ofMonth[0], iso(isoToDays(date))));
  }

  // "شنبه آینده", "جمعه ی بعد": never today. "جمعه بعد از ظهر" is not one.
  const following = word(`(${WEEKDAY}) (?:ی )?(?:آینده|بعدی?|دیگه)(?! از)`, 'u').exec(s);
  if (following && !HAS_WEEK.test(s)) {
    const ahead = pyMod(WEEKDAY_INDEX(following[1]) - weekday(reference), 7) || 7;
    return tidy(s.replace(following[0], iso(reference + ahead)));
  }

  // A weekday on its own is the coming one. resolve() stays inside the current week.
  const named = word(WEEKDAY, 'u').exec(s);
  if (named && !HAS_WEEK.test(s) && !IS_PAST.test(s) && !word('next', 'u').test(s)) {
    const ahead = pyMod(WEEKDAY_INDEX(named[0]) - weekday(reference), 7);
    s = tidy(s.replace(named[0], iso(reference + ahead)));
  }
  return s;
}

const NAMES_DAY = new RegExp(
  `\\d{4}[-/]\\d{1,2}[-/]\\d{1,2}|${START}(?:امروز|فردا|دیروز|today|tomorrow|yesterday|هفته|week|روز \\d{1,2}|${WEEKDAY}|\\d{1,2} (?:${MONTH})|(?:${EN_MONTHS.join('|')}) \\d{1,2})${END}`,
  'u'
);

/** Whether the text itself says which day, rather than the day being assumed. */
export const namesDay = (normalizedText: string): boolean => NAMES_DAY.test(normalizedText);
