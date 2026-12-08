/**
 * Port of `analyse_image()` from `ai_analyse.py` (DateVision V4).
 *
 * The Python original reads the image itself and runs EasyOCR; this version is
 * deliberately pure — it takes the OCR lines that the native recogniser already
 * produced. That keeps the whole decision layer unit-testable in Node and lets
 * the same regression fixtures from the Docker project be replayed on device.
 *
 * Behaviour kept from V4:
 *   - aligned repeated short dates in a left/central column anchor the messages
 *     below them (chat date separators);
 *   - UI furniture (`@handle`, `last seen`, bare timestamps) is ignored;
 *   - the *whole message* is resolved, never just the NER spans;
 *   - a malformed clock after `ساعت`/`at` triggers one cropped re-read and is
 *     never silently guessed;
 *   - ambiguous AM/PM clocks come back as `time_candidates`, not a time;
 *   - several distinct messages stay `ambiguous` instead of being collapsed.
 */

import {
  classifySeparators,
  isNonEventPrefix,
  isSuspicious,
  timeToken,
  validClocks,
  type Box,
  type OcrRow,
} from './patterns';
import { normalize, resolve, type ResolveResult } from './resolver';

export interface Entity {
  type: string;
  start: number;
  end: number;
  text: string;
}

/** One reading of a cropped line during the malformed-clock retry. */
export interface RetryReading {
  text: string;
  /** Clock strings (`HH:MM`) recovered from this reading, if any. */
  clocks?: string[];
  error?: string;
}

export interface Candidate extends ResolveResult {
  model_entities: Entity[];
  ocr_score: number;
  bbox: number[][];
  reference_date: string;
  reference_source: ReferenceSource;
  normalized_text: string;
  ocr_retry?: RetryReading[];
}

export type ReferenceSource = 'device_date' | 'chat_date_separator';

export interface ChatMetadata {
  type: 'UI_DATE_SEPARATOR';
  date: string;
  raw_text: string;
  bbox: number[][];
}

export interface DateVisionResult {
  status: ResolveResult['status'];
  /** One entry per distinct message that carried a date or time. */
  candidates: Candidate[];
  chat_metadata: ChatMetadata[];
  /** The message itself when exactly one was found — the common case. */
  primary?: Candidate;
}

export interface AnalyseOptions {
  rows: OcrRow[];
  /** Width of the source image in pixels, for the separator heuristic. */
  width: number;
  /** The day the screenshot was taken. Relative words resolve against it. */
  reference: Date;
  /** NER pass — diagnostics only, exactly as in V4. */
  entities: (text: string) => Promise<Entity[]>;
  /** Cropped re-read for a malformed clock. Omit to disable retries. */
  retryClocks?: (box: Box) => Promise<RetryReading[]>;
  /** Disable the chat-separator context (V4 `--device-only`). */
  useContext?: boolean;
  /** Disable the malformed-clock retry (V4 `--no-retry`). */
  useRetry?: boolean;
}

function corners(box: Box): number[][] {
  return [
    [box.x0, box.y0],
    [box.x1, box.y0],
    [box.x1, box.y1],
    [box.x0, box.y1],
  ];
}

function pad(value: number): string {
  return String(value).padStart(2, '0');
}

/**
 * A `YYYY-MM-DD` separator date as local midnight.
 *
 * `resolve()` interprets its reference as a wall-clock instant and converts it
 * to a calendar day in local time, so building the anchor from UTC would shift
 * it a day west of Greenwich.
 */
function resolveDate(date: string): Date {
  const [year, month, day] = date.split('-').map(Number);
  return new Date(year, month - 1, day);
}

/**
 * Picks a retry clock only when the readings agree.
 *
 * V4 required two of three preprocessing variants to agree. The native OCR
 * engine exposes no grayscale/invert variants, so a single re-read is accepted
 * when it is the only reading; with two or more readings the original
 * two-vote rule still applies.
 */
export function agreedClock(readings: RetryReading[]): string | null {
  const votes = new Map<string, number>();

  for (const reading of readings) {
    if (reading.error) continue;
    const clocks = reading.clocks ?? (reading.text ? validClocks(reading.text) : []);
    if (clocks.length !== 1) continue;
    votes.set(clocks[0], (votes.get(clocks[0]) ?? 0) + 1);
  }

  if (votes.size !== 1) return null;

  const [clock, count] = [...votes.entries()][0];
  const required = readings.length === 1 ? 1 : 2;
  return count >= required ? clock : null;
}

export async function analyseScreenshot(options: AnalyseOptions): Promise<DateVisionResult> {
  const { rows, width, reference, entities } = options;
  const useContext = options.useContext ?? true;
  const useRetry = options.useRetry ?? true;

  const ordered = [...rows].sort((a, b) => a.box.y0 - b.box.y0);
  const separators = useContext ? classifySeparators(ordered, width, reference) : new Map();

  let anchor = reference;
  let anchorSource: ReferenceSource = 'device_date';
  const metadata: ChatMetadata[] = [];
  const candidates: Candidate[] = [];

  for (let index = 0; index < ordered.length; index++) {
    const row = ordered[index];
    const s = normalize(row.text);
    const bbox = corners(row.box);

    const separator = separators.get(index);
    if (separator) {
      anchor = resolveDate(separator.date);
      anchorSource = 'chat_date_separator';
      metadata.push({
        type: 'UI_DATE_SEPARATOR',
        date: separator.date,
        raw_text: row.text,
        bbox: corners(separator.box),
      });
      continue;
    }

    // Standalone UI timestamps / handles / status lines are not events.
    if (/^[\d\s:;./-]+$/.test(s) && !/\d{4}[-/]\d{1,2}[-/]\d{1,2}/.test(s)) continue;
    if (isNonEventPrefix(row.text)) continue;

    let corrected = s;
    let evidence: RetryReading[] | undefined;
    const malformed = isSuspicious(s);

    if (malformed && useRetry && options.retryClocks) {
      evidence = await options.retryClocks(row.box);
      const clock = agreedClock(evidence);
      const token = timeToken(s);

      if (clock && token) {
        corrected = `${s.slice(0, token.start)}${clock}${s.slice(token.end)}`;
      }
    }

    const modelEntities = await entities(corrected);
    const resolved = resolve(corrected, anchor, 'jalali', 5);

    if (resolved.status === 'not_found') continue;

    // The retry did not produce a trustworthy clock: keep the date, drop the time.
    if (malformed && isSuspicious(corrected)) {
      resolved.time = null;
      resolved.hour = null;
      resolved.minute = null;
      resolved.issues.push('ocr_time_unresolved');
      resolved.status = resolved.date ? 'partial' : 'ambiguous';
    }

    if (
      resolved.hour !== null &&
      resolved.minute !== null &&
      resolved.issues.includes('AM/PM unspecified')
    ) {
      const hour = resolved.hour;
      const minute = resolved.minute;

      if (minute >= 0 && minute < 60 && hour >= 1 && hour <= 12) {
        resolved.time_candidates = [
          `${pad(hour % 12)}:${pad(minute)}`,
          `${pad((hour % 12) + 12)}:${pad(minute)}`,
        ];
        resolved.time = null;
        resolved.status = resolved.issues.length === 1 ? 'partial' : 'ambiguous';
      }
    }

    candidates.push({
      ...resolved,
      raw_text: row.text,
      normalized_text: corrected,
      reference_date: anchor.toISOString().slice(0, 10),
      reference_source: anchorSource,
      ocr_score: row.confidence,
      bbox,
      model_entities: modelEntities,
      ...(evidence ? { ocr_retry: evidence } : {}),
    });
  }

  if (candidates.length === 1) {
    return {
      status: candidates[0].status,
      candidates,
      chat_metadata: metadata,
      primary: candidates[0],
    };
  }

  return {
    status: candidates.length > 0 ? 'ambiguous' : 'not_found',
    candidates,
    chat_metadata: metadata,
  };
}
