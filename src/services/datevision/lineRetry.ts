/**
 * A second look at the lines that hold a day or a time.
 *
 * Tesseract can read a short line wrong at one picture size and right at the
 * next: "۲۸ ام بهمن ساعت ۵ بریم" became "28 ام ssnds 1 مایت 5 بریم", which is
 * another month and no hour. Such a line is read again at a few sizes, and the
 * day and the hour that most readings agree on win.
 */
import { bounds, type OcrRow } from './analyse';
import { withoutSentTime } from './chatContext';
import { namesDay, rewriteDay } from './dayWording';
import { EN_MONTHS, MONTHS, normalize, resolve } from './resolver';
import { isSuspicious } from './timeRules';

/** Sizes to read at, relative to the screenshot. */
export const RETRY_SCALES = [0.75, 1.25, 0.625];
/** Each line takes a moment on a phone. */
const MAX_LINES = 5;
/** Below this, Latin words in a chat may be Persian ones: "۲۸ ام" read as "YA al". */
const UNSURE = 0.7;

export interface Region {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface RetryOptions {
  width: number;
  height: number;
  referenceIso: string;
  /** Bubbles carry the time they were sent, which is not what they are about. */
  isChat: boolean;
  /** Returns the lines of text in a region, read at the given scale. */
  reread: (region: Region, scale: number) => Promise<string[]>;
  step?: (message: string) => void;
}

interface Reading {
  text: string;
  day: string | null;
  time: string | null;
}

const PERSIAN = /[\u0620-\u064a\u067e\u0686\u0698\u06a9\u06af\u06cc]/;
const NAMES_MONTH = new RegExp(`(?<!\\p{L})(?:${[...MONTHS, ...EN_MONTHS].join('|')})(?!\\p{L})`, 'u');

function read(text: string, referenceIso: string): Reading {
  const s = rewriteDay(normalize(text), referenceIso);
  const found = resolve(s, referenceIso, 'jalali', 5);
  if (found.status === 'invalid') return { text, day: null, time: null };
  const hasTime = found.hour != null && !isSuspicious(s);
  return {
    text,
    day: namesDay(s) ? found.date : null,
    time: hasTime ? `${found.hour}:${found.minute ?? 0}` : null,
  };
}

/** The line with room around it, inside the picture. */
function around([box]: OcrRow, width: number, height: number): Region {
  const [x0, y0, x1, y1] = bounds(box);
  const margin = Math.round(width * 0.035);
  const left = Math.max(0, Math.floor(x0 - margin));
  const top = Math.max(0, Math.floor(y0 - margin));
  return {
    left,
    top,
    width: Math.min(width, Math.ceil(x1 + margin)) - left,
    height: Math.min(height, Math.ceil(y1 + margin)) - top,
  };
}

/** What at least two readings say; `readings[0]`, the first look, wins a tie. */
function agreed(readings: Reading[], field: 'day' | 'time'): string | null {
  let best: { value: string; votes: number } | null = null;
  for (const value of new Set(readings.map((r) => r[field]))) {
    if (value === null) continue;
    const same = readings.filter((r) => r[field] === value);
    // A lost month leaves "28 ام", so a reading that names one counts for more.
    const named = field === 'day' && same.some((r) => NAMES_MONTH.test(normalize(r.text)));
    const votes = same.length + (named ? 0.5 : 0);
    if (same.length >= 2 && (!best || votes > best.votes)) best = { value, votes };
  }
  return best?.value ?? null;
}

const score = (r: Reading, day: string | null, time: string | null) =>
  (day && r.day === day ? 2 : 0) + (time && r.time === time ? 2 : 0) -
  // A value that the others do not share is more likely a mistake.
  (r.day && r.day !== day ? 1 : 0) - (r.time && r.time !== time ? 1 : 0);

export async function retryLines(rows: OcrRow[], options: RetryOptions): Promise<OcrRow[]> {
  const { width, height, referenceIso, isChat, reread, step = () => {} } = options;
  const out = [...rows];

  const worth = rows.flatMap((row, index) => {
    const s = normalize(row[1]);
    const persian = PERSIAN.test(s);
    const first = read(row[1], referenceIso);
    const found = (first.day ? 1 : 0) + (first.time ? 1 : 0);
    const words = s.split(' ').filter((token) => /\p{L}{2}/u.test(token)).length;
    if (!persian) return isChat && row[2] < UNSURE && words >= 2 ? [{ row, index, first, found: 0 }] : [];
    // Digits among words may be a date whose words were lost.
    if (!found && !s.includes('ساعت') && !(/\d/.test(s) && words >= 2)) return [];
    return [{ row, index, first, found }];
  });
  // After the lines that already say something, the newest messages come first.
  worth.sort((a, b) => b.found - a.found || bounds(b.row[0])[1] - bounds(a.row[0])[1]);

  for (const { row, index, first } of worth.slice(0, MAX_LINES)) {
    const readings = [first];
    for (const scale of RETRY_SCALES) {
      const lines = await reread(around(row, width, height), scale).catch((error) => {
        step(`could not read a line again: ${String(error).slice(0, 80)}`);
        return [] as string[];
      });
      const best = lines
        .filter((line) => PERSIAN.test(line))
        .map((line) => read(isChat ? withoutSentTime(line) : line, referenceIso))
        .sort((a, b) => Number(!!b.day) + Number(!!b.time) - Number(!!a.day) - Number(!!a.time))[0];
      if (best) readings.push(best);
      const settled =
        readings.length === 3 &&
        first.day && first.time &&
        readings.every((r) => r.day === first.day && r.time === first.time);
      if (settled) break;
    }

    const day = agreed(readings, 'day');
    const time = agreed(readings, 'time');
    // Earlier readings win a tie, so the first look stays unless another is better.
    const winner = readings.reduce((a, b) => (score(b, day, time) > score(a, day, time) ? b : a));
    if (winner === first) continue;
    step(`read again: “${row[1].slice(0, 80)}”`);
    step(`now reads “${winner.text.slice(0, 80)}”`);
    out[index] = [row[0], winner.text, row[2]];
  }
  return out;
}
