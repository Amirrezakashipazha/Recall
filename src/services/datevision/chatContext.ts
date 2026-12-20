/**
 * Chat screens: tells the time a message was sent from a time it talks about.
 *
 * Every bubble carries a clock ("17:46 ✓✓"), and none of them is an event. This
 * runs before analyseRows and is not part of the Python port.
 */
import { bounds, type OcrRow } from './analyse';
import { daysToIso, isoToDays } from './calendar';
import { normalize, resolve } from './resolver';

export interface ChatContext {
  isChat: boolean;
  /** The rows without sent times. Unchanged when this is not a chat. */
  rows: OcrRow[];
  /** The day a separator such as "Yesterday" stands for, for analyseRows. */
  separator: (row: OcrRow) => string | undefined;
  /** When the message in this box was sent, in minutes of its day, if that was readable. */
  sentAt: (box: number[][]) => number | undefined;
}

/** Wording that only chat apps put on screen. */
const CHAT_UI = [
  /^(?:last seen|آخرین بازدید|pinned message|پیام سنجاق|پیام پین)/,
  /^(?:saved messages|پیام های ذخیره)/,
  // The message box's placeholder, with its icons read as stray characters.
  /پیام خود را/,
  /^\W*(?:message|type a message|write a message|imessage|online|typing)\W*$/,
  /^[^\p{L}]*(?:پیام|پیام بنویسید|نوشتن پیام|پیام\.\.\.|آنلاین|در حال نوشتن)[^\p{L}]*$/u,
];

const CLOCK = /^[^\p{L}\p{N}]*(\d{1,2}):(\d{2})[^\p{L}\p{N}]*$/u;
/** Small print: "pm" is often read as "pu" or "pv". */
const PM = /^(?:p[a-z]|p\.m\.|ب\.ظ)$/;
const MERIDIEM = /^(?:am|p[a-z]|a\.m\.|p\.m\.|ق\.ظ|ب\.ظ)$/;
/** A clock after one of these is what the message is about. */
const CUE = /^(?:ساعت|at|@|تا|از|until|till|by|from|around|حدود|-|–|—)$/;
const SEPARATOR = /^(?:today|yesterday|امروز|دیروز|monday|tuesday|wednesday|thursday|friday|saturday|sunday|شنبه|یکشنبه|دوشنبه|سه شنبه|چهارشنبه|پنجشنبه|جمعه)$/;

interface Stamp {
  index: number;
  minutes: number;
  /** The row without its sent time and the read marks next to it. */
  rest: string;
  /** Something like "✓✓" stood next to the clock. */
  marked: boolean;
}

/** Read marks come out of OCR as one or two short scraps: "VV", "W", "©". */
const isScrap = (token: string) => token.length <= 3 && !CUE.test(token);

/** Finds a sent time at either end of a row. */
function findStamp(text: string, index: number): Stamp | null {
  const tokens = normalize(text).split(' ');

  const read = (position: number, rest: string[], scraps: string[]): Stamp | null => {
    const clock = CLOCK.exec(tokens[position]);
    if (!clock || scraps.length > 2 || !scraps.every(isScrap)) return null;
    if (CUE.test(tokens[position - 1] ?? '')) return null;
    let hour = Number(clock[1]);
    if (scraps.some((s) => PM.test(s)) && hour < 12) hour += 12;
    return {
      index,
      minutes: hour * 60 + Number(clock[2]),
      rest: rest.join(' '),
      marked: scraps.some((s) => !MERIDIEM.test(s)),
    };
  };

  const isClock = (token: string) => CLOCK.test(token);
  const last = tokens.findLastIndex(isClock);
  if (last < 0) return null;
  const first = tokens.findIndex(isClock);
  return (
    read(last, tokens.slice(0, last), tokens.slice(last + 1)) ??
    // Persian rows start at the right, which is where the sent time sits.
    read(
      first,
      tokens.slice(first + (MERIDIEM.test(tokens[first + 1] ?? '') ? 2 : 1)),
      tokens.slice(0, first)
    )
  );
}

/** The text of one chat line without the time it was sent. */
export const withoutSentTime = (text: string): string => findStamp(text, 0)?.rest ?? text;

/** Sent times only go forward down the screen: keeps the longest run that does. */
function inOrder(stamps: Stamp[]): Stamp[] {
  const best: Stamp[][] = [];
  stamps.forEach((stamp, i) => {
    let run: Stamp[] = [];
    for (let j = 0; j < i; j++) {
      if (stamps[j].minutes <= stamp.minutes && best[j].length > run.length) run = best[j];
    }
    best.push([...run, stamp]);
  });
  return best.reduce((a, b) => (b.length > a.length ? b : a), []);
}

export function readChatContext(rows: OcrRow[], width: number, referenceIso: string): ChatContext {
  const ordered = [...rows].sort((a, b) => bounds(a[0])[1] - bounds(b[0])[1]);
  const hasChatUi = ordered.some(([, text]) => CHAT_UI.some((re) => re.test(normalize(text))));

  const stamps = ordered
    .map(([, text], i) => findStamp(text, i))
    .filter((stamp): stamp is Stamp => stamp !== null);
  const run = inOrder(stamps);

  // Without chat wording, read marks are what separates a chat from a timetable.
  const isChat = hasChatUi || run.filter((stamp) => stamp.marked).length >= 2;
  if (!isChat) return { isChat, rows, separator: () => undefined, sentAt: () => undefined };

  // A clock with read marks is a sent time even where OCR got its digits wrong.
  // So is one that stands alone, next to nothing but a letter or two of noise.
  const alone = (stamp: Stamp) => stamp.rest.split(' ').every((token) => token.length <= 2);
  const sent = new Map(
    [...run, ...stamps.filter((stamp) => stamp.marked || alone(stamp))].map((stamp) => [stamp.index, stamp])
  );
  const sentAt = new Map(run.map((stamp) => [bounds(ordered[stamp.index][0]).join(), stamp.minutes]));
  const cleaned: OcrRow[] = [];
  ordered.forEach((row, i) => {
    const stamp = sent.get(i);
    if (!stamp) cleaned.push(row);
    else if (stamp.rest) cleaned.push([row[0], stamp.rest, row[2]]);
  });

  return {
    isChat,
    rows: cleaned,
    sentAt: (box) => sentAt.get(bounds(box).join()),
    separator: ([box, text]) => {
      const s = normalize(text);
      const [x0, , x1] = bounds(box);
      if (!SEPARATOR.test(s) || Math.abs((x0 + x1) / 2 - width / 2) > width * 0.08) return undefined;
      const { date } = resolve(s, referenceIso, 'jalali', 5);
      // Messages are from the past, so "Friday" is the last one, not the next.
      return date && date > referenceIso ? daysToIso(isoToDays(date) - 7) : (date ?? undefined);
    },
  };
}
