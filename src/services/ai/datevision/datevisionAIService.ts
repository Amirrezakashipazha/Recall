/**
 * DateVision — the only screenshot analyzer in this build. Fully offline.
 *
 * Pipeline:
 *   1. OCR (~/datevision/ocr.ts): PaddleOCR PP-OCRv5 `arabic` pack, bundled in
 *      the app. Reads Persian, English and Persian/Arabic digits.
 *   2. Decision (~/datevision/analyser.ts): chat date separators, UI noise,
 *      malformed-clock retry, one candidate per message.
 *   3. NER (~/datevision/extractor.ts): the exported ONNX BiGRU tags DATE/TIME
 *      spans. Diagnostics only — the deterministic resolver has the final say,
 *      exactly as in the Docker pipeline.
 *   4. Resolver (~/datevision/resolver.ts): Jalali/Gregorian date + clock.
 *
 * No network call is made at any stage, and no API key exists in this path.
 */

import { Platform } from 'react-native';

import type { ScreenshotAnalysis } from '@/types';
import { log } from '@/services/logger';

import { normalizeAnalysis } from '../analysisSchema';
import {
  PermanentAIError,
  TransientAIError,
  type AnalysisContext,
  type ScreenshotAIService,
} from '../types';
import { analyseScreenshot, type Candidate, type DateVisionResult } from './analyser';
import { extractEntities } from './extractor';
import { loadDatevisionModel } from './onnxModel';
import { recognizeRegion, recognizeScreenshot, warmUpOcr, type OcrPage } from './ocr';

/** OCR failures worth retrying later rather than dropping the screenshot. */
const TRANSIENT_OCR_CODES = new Set(['out-of-memory', 'download-failed', 'checksum-mismatch', 'internal']);

let nerUnavailable = false;

function errorCode(error: unknown): string | undefined {
  if (typeof error === 'object' && error !== null && 'code' in error) {
    const code = (error as { code?: unknown }).code;
    return typeof code === 'string' ? code : undefined;
  }
  return undefined;
}

function toOcrError(error: unknown): Error {
  if (error instanceof PermanentAIError || error instanceof TransientAIError) return error;

  const code = errorCode(error);
  const message = error instanceof Error ? error.message : String(error);

  if (code && TRANSIENT_OCR_CODES.has(code)) {
    return new TransientAIError(`On-device OCR failed (${code}): ${message}`);
  }

  return new PermanentAIError(`On-device OCR unavailable${code ? ` (${code})` : ''}: ${message}`);
}

function unique(values: string[]): string[] {
  return [...new Set(values)];
}

function snippet(text: string, limit = 64): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  return clean.length > limit ? `${clean.slice(0, limit - 1).trimEnd()}…` : clean;
}

const STATUS_RANK: Record<string, number> = {
  complete: 0,
  partial: 1,
  ambiguous: 2,
  invalid: 3,
  not_found: 4,
};

/** When several messages resolved, surface the most certain one. */
function pickBest(candidates: Candidate[]): Candidate | null {
  if (candidates.length === 0) return null;

  return [...candidates].sort((a, b) => {
    const byStatus = (STATUS_RANK[a.status] ?? 5) - (STATUS_RANK[b.status] ?? 5);
    if (byStatus !== 0) return byStatus;
    if (a.date && b.date && a.date !== b.date) return a.date < b.date ? -1 : 1;
    return b.ocr_score - a.ocr_score;
  })[0];
}

function confidenceFor(candidate: Candidate | null): number {
  if (!candidate) return 0.3;

  const base =
    candidate.status === 'complete'
      ? 0.88
      : candidate.status === 'partial'
        ? 0.72
        : candidate.status === 'ambiguous'
          ? 0.55
          : 0.4;

  // Confidence is never allowed to outrun the OCR that produced the line.
  const ocrWeight = 0.6 + 0.4 * Math.min(1, Math.max(0, candidate.ocr_score));
  return Math.min(0.95, Math.max(0.05, base * ocrWeight));
}

function toScreenshotAnalysis(result: DateVisionResult, page: OcrPage): ScreenshotAnalysis {
  const candidates = result.candidates;
  const primary = result.primary ?? pickBest(candidates);

  const dates = unique(candidates.map((candidate) => candidate.date).filter((value): value is string => Boolean(value)));
  const times = unique(candidates.map((candidate) => candidate.time).filter((value): value is string => Boolean(value)));

  const title = primary?.normalized_text
    ? snippet(primary.normalized_text)
    : snippet(page.lines[0]?.text ?? '', 48) || 'Screenshot';

  const details: string[] = [];

  if (primary?.date) {
    details.push(`Date ${primary.date}${primary.day_of_week ? ` (${primary.day_of_week})` : ''}`);
  }
  if (primary?.time) {
    details.push(`time ${primary.time}`);
  } else if (primary?.time_candidates?.length) {
    details.push(`time ${primary.time_candidates.join(' or ')} (AM/PM unclear)`);
  } else if (primary?.issues.includes('ocr_time_unresolved')) {
    details.push('time could not be read');
  }
  if (primary?.reference_source === 'chat_date_separator' && primary.reference_date) {
    details.push(`anchored to the chat date separator ${primary.reference_date}`);
  }

  const summaryParts: string[] = [];
  if (candidates.length > 1) {
    summaryParts.push(`Found ${String(candidates.length)} dated messages.`);
    if (details.length > 0) summaryParts.push(`${details.join(', ')}.`);
  } else if (details.length > 0) {
    summaryParts.push(`${details.join(', ')}.`);
  } else {
    summaryParts.push('No date or time was found in this screenshot.');
  }

  const hasDate = Boolean(primary?.date);
  const hasTime = Boolean(primary?.time);

  const suggestedActions: ScreenshotAnalysis['suggestedActions'] = [];
  if (primary?.date) {
    suggestedActions.push({
      type: 'calendar',
      label: 'Add to calendar',
      dueAt: hasTime ? `${primary.date}T${primary.time}:00` : primary.date,
    });
  } else if (primary?.time) {
    suggestedActions.push({ type: 'reminder', label: 'Set reminder' });
  }

  const tags = unique([
    'offline',
    primary?.calendar ?? '',
    hasDate ? 'date' : '',
    hasTime ? 'time' : '',
    candidates.length > 1 ? 'ambiguous' : '',
  ]).filter(Boolean);

  return {
    title: title || 'Screenshot',
    summary: summaryParts.join(' '),
    category: hasDate ? (hasTime ? 'events' : 'tasks') : hasTime ? 'tasks' : 'other',
    confidence: confidenceFor(primary),
    likelyIntent: hasDate ? (hasTime ? 'attend_event' : 'follow_up') : hasTime ? 'follow_up' : 'remember_detail',
    entities: {
      people: [],
      products: [],
      brands: [],
      locations: [],
      prices: [],
      dates,
      times,
      urls: [],
    },
    tags,
    suggestedActions,
    source: 'vision',
  };
}

function emptyAnalysis(): ScreenshotAnalysis {
  return normalizeAnalysis(
    {
      title: 'Screenshot',
      summary: 'No text was recognised in this screenshot.',
      category: 'other',
      confidence: 0.25,
      likelyIntent: 'remember_detail',
      entities: { people: [], products: [], brands: [], locations: [], prices: [], dates: [], times: [], urls: [] },
      tags: ['offline'],
      suggestedActions: [],
    },
    'vision'
  );
}

class DateVisionScreenshotAIService implements ScreenshotAIService {
  readonly name = 'datevision' as const;

  /** Models are bundled, so the analyzer is always available. */
  isConfigured(): boolean {
    return true;
  }

  async analyze(screenshotUri: string, context: AnalysisContext = {}): Promise<ScreenshotAnalysis> {
    const capturedAt = context.capturedAt ?? Date.now();
    // OCR wants the original pixels, not the 1568px copy kept for storage.
    const uri = context.originalUri ?? screenshotUri;

    let page: OcrPage;
    if (context.ocrPage) {
      page = context.ocrPage;
    } else {
      try {
        page = await recognizeScreenshot(uri);
      } catch (error) {
        throw toOcrError(error);
      }
    }

    if (page.lines.length === 0) {
      log.info('datevision', 'no text recognised');
      return emptyAnalysis();
    }

    const entities = async (text: string) => {
      if (nerUnavailable) return [];
      try {
        return await extractEntities(text);
      } catch (error) {
        // The resolver does not need the NER pass; losing it must not lose the date.
        nerUnavailable = true;
        log.warn('datevision', 'NER model unavailable, continuing with the resolver only', error);
        return [];
      }
    };

    const result = await analyseScreenshot({
      rows: page.lines,
      width: page.width,
      reference: new Date(capturedAt),
      entities,
      retryClocks: (box) => recognizeRegion(uri, box, page.width),
    });

    log.info(
      'datevision',
      `${result.status} via ${page.engine}: ${String(page.lines.length)} lines, ${String(result.candidates.length)} candidate(s)`
    );

    return normalizeAnalysis(toScreenshotAnalysis(result, page), 'vision');
  }
}

export const datevisionAIService: ScreenshotAIService = new DateVisionScreenshotAIService();

/**
 * Loads the OCR and NER models ahead of the first screenshot.
 *
 * Both load lazily anyway; warming them at startup keeps the first analysis
 * from paying for the load while the user is looking at the screen.
 */
export async function warmUpDateVision(): Promise<void> {
  // Neither engine exists in the web bundle; asking for them only logs noise.
  if (Platform.OS === 'web') return;

  const results = await Promise.allSettled([warmUpOcr(), loadDatevisionModel()]);

  for (const result of results) {
    if (result.status === 'rejected') {
      log.warn('datevision', 'model warm-up failed', result.reason);
    }
  }
}
