/**
 * Port of ai_analyse.py's row-level logic: date separators, time repair,
 * candidate assembly. Pure functions over OCR rows, so it runs (and is tested)
 * without a device. OCR itself and the crop-retry are injected by the caller.
 */
import { EntitySpan } from './ner';
import { DATE_ONLY_RE, TIME_TOKEN_SOURCE, isSuspicious } from './timeRules';
import { normalize, resolve, ResolveResult } from './resolver';

/** One OCR line: quadrilateral box [[x,y]×4], text, confidence. */
export type OcrRow = [number[][], string, number];

export interface RetryOutcome {
  clock: string | null;
  evidence: unknown[];
}

export interface AnalyseOptions {
  imageWidth: number;
  referenceIso: string;
  /** Model entities for the corrected text (diagnostic only, as in Python). */
  entities?: (text: string, referenceIso: string) => Promise<EntitySpan[]>;
  /** Re-reads a malformed time line from a crop; returns the agreed clock or null. */
  retryClock?: (box: number[][], text: string) => Promise<RetryOutcome>;
  /** Chat screens: detect separators such as "Tuesday 12 May". Default true. */
  context?: boolean;
  /** Rows already known to be chat date separators, e.g. "Yesterday". Not in the Python. */
  separators?: (row: OcrRow) => string | undefined;
  /** Rewrites a normalized row before it is resolved against its anchor day. Not in the Python. */
  rewrite?: (text: string, anchorIso: string) => string;
}

export interface Candidate extends ResolveResult {
  normalized_text: string;
  reference_date: string;
  reference_source: string;
  ocr_score: number;
  bbox: number[][];
  model_entities: EntitySpan[];
  ocr_retry?: unknown[];
}

export interface ChatMetadata {
  type: 'UI_DATE_SEPARATOR';
  date: string;
  raw_text: string;
  bbox: number[][];
}

export interface AnalyseResult {
  status: string;
  candidates?: Candidate[];
  chat_metadata: ChatMetadata[];
  [extra: string]: unknown;
}

/** Python bounds(box): min/max of the quadrilateral. */
export function bounds(box: number[][]): [number, number, number, number] {
  const xs = box.map((p) => p[0]);
  const ys = box.map((p) => p[1]);
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}

/**
 * Port of classify(): a repeated, aligned, short standalone date in the left or
 * central column is a chat separator. Returns row index → resolved ISO date.
 */
export function classifySeparators(rows: OcrRow[], width: number, referenceIso: string): Map<number, string> {
  const possible: { i: number; x: number; y: number; date: string }[] = [];
  rows.forEach(([box, text], i) => {
    const s = normalize(text);
    const [x0, y0, x1] = bounds(box);
    if (DATE_ONLY_RE.test(s) && x1 - x0 < width * 0.32 && (x0 + x1) / 2 < width * 0.65) {
      const r = resolve(s, referenceIso, 'jalali', 5);
      if (r.date && r.status !== 'invalid') possible.push({ i, x: (x0 + x1) / 2, y: y0, date: r.date });
    }
  });
  const separators = new Map<number, string>();
  for (const p of possible) {
    const conflicting = possible.some(
      (q) => q.i !== p.i && Math.abs(p.x - q.x) < width * 0.045 && Math.abs(p.y - q.y) > 10 && p.date !== q.date
    );
    if (conflicting) separators.set(p.i, p.date);
  }
  return separators;
}

/**
 * Port of analyse_image() over already-read OCR rows. Returns the same shape as
 * the Python: a single candidate is merged at the top level, otherwise a
 * `candidates` list with status `ambiguous` (or `not_found`).
 */
export async function analyseRows(rows: OcrRow[], options: AnalyseOptions): Promise<AnalyseResult> {
  const ordered = [...rows].sort((a, b) => bounds(a[0])[1] - bounds(b[0])[1]);
  const useContext = options.context ?? true;
  const separators = useContext
    ? classifySeparators(ordered, options.imageWidth, options.referenceIso)
    : new Map<number, string>();

  let anchor = options.referenceIso;
  let anchorSource = 'device_date';
  const metadata: ChatMetadata[] = [];
  const candidates: Candidate[] = [];

  for (let i = 0; i < ordered.length; i++) {
    const [box, text, score] = ordered[i];
    const s = normalize(text);
    const bbox = box.map((p) => p.map(Number));

    const separatorDate = separators.get(i) ?? options.separators?.(ordered[i]);
    if (separatorDate !== undefined) {
      anchor = separatorDate;
      anchorSource = 'chat_date_separator';
      metadata.push({ type: 'UI_DATE_SEPARATOR', date: anchor, raw_text: text, bbox });
      continue;
    }
    if (/^[\d\s:;./-]+$/.test(s) && !DATE_ONLY_RE.test(s)) continue;
    if (/^(?:@|last seen|pinned message|آخرین بازدید)/.test(s)) continue;

    let corrected = options.rewrite?.(s, anchor) ?? s;
    let evidence: unknown[] = [];
    const malformed = isSuspicious(s);
    if (malformed && options.retryClock) {
      const retry = await options.retryClock(box, text);
      evidence = retry.evidence;
      if (retry.clock) {
        const m = new RegExp(TIME_TOKEN_SOURCE, 'u').exec(s);
        if (m) {
          const start = m.index + m[0].length - m[1].length;
          const repaired = s.slice(0, start) + retry.clock + s.slice(start + m[1].length);
          corrected = options.rewrite?.(repaired, anchor) ?? repaired;
        }
      }
    }

    const modelEntities = options.entities ? await options.entities(corrected, anchor) : [];
    const r = resolve(corrected, anchor, 'jalali', 5);
    if (r.status === 'not_found') continue;

    if (malformed && isSuspicious(corrected)) {
      r.time = null;
      delete r.hour;
      delete r.minute;
      r.issues.push('ocr_time_unresolved');
      r.status = r.date ? 'partial' : 'ambiguous';
    }
    if (r.hour != null && r.minute != null && r.issues.includes('AM/PM unspecified')) {
      const h = r.hour;
      const m = r.minute;
      if (m >= 0 && m < 60 && h >= 1 && h <= 12) {
        r.time_candidates = [
          `${String(h % 12).padStart(2, '0')}:${String(m).padStart(2, '0')}`,
          `${String((h % 12) + 12).padStart(2, '0')}:${String(m).padStart(2, '0')}`,
        ];
        r.time = null;
        r.status = r.issues.length === 1 ? 'partial' : 'ambiguous';
      }
    }

    const candidate: Candidate = {
      ...r,
      raw_text: text,
      normalized_text: corrected,
      reference_date: anchor,
      reference_source: anchorSource,
      ocr_score: Number(score),
      bbox,
      model_entities: modelEntities,
    };
    if (evidence.length) candidate.ocr_retry = evidence;
    candidates.push(candidate);
  }

  if (candidates.length === 1) return { ...candidates[0], chat_metadata: metadata } as AnalyseResult;
  return {
    status: candidates.length ? 'ambiguous' : 'not_found',
    candidates,
    chat_metadata: metadata,
  };
}

