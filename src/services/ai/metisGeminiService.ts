import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';

import { config, metisEndpoint } from '@/services/config';
import { civilToDays } from '@/services/datevision/calendar';
import { MONTHS as JALALI_MONTHS, parts } from '@/services/datevision/resolver';
import { log } from '@/services/logger';
import type { ScreenshotAnalysis } from '@/types';

import { normalizeAnalysis } from './analysisSchema';
import {
  GEMINI_ANALYSIS_SCHEMA,
  SYSTEM_INSTRUCTION,
  buildUserPrompt,
  type PromptContext,
} from './visionPrompt';
import { PermanentAIError, TransientAIError, type AnalysisContext, type ScreenshotAIService } from './types';

/**
 * Longest edge sent to Gemini.
 *
 * The on-phone OCR wants every pixel it can get (see imagePreparation.ts), but
 * Gemini reads small text well below that, and a 3200px JPEG is several
 * megabytes of base64 over a mobile connection in Iran. 1600 keeps Persian
 * body text legible while cutting the upload by roughly four.
 */
const CLOUD_MAX_EDGE = 1600;
const CLOUD_QUALITY = 0.7;

const REQUEST_TIMEOUT_MS = 60_000;

const WEEKDAYS = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
];

function pad(n: number): string {
  return String(n).padStart(2, '0');
}

/** The capture day on the Persian calendar, named and numbered. */
function jalaliAnchor(captured: Date): string {
  const days = civilToDays(captured.getFullYear(), captured.getMonth() + 1, captured.getDate());
  const [year, month, day] = parts(days, 'jalali');
  return `${day} ${JALALI_MONTHS[month - 1]} ${year} (${year}-${pad(month)}-${pad(day)})`;
}

function promptContextFor(context: AnalysisContext): PromptContext {
  const captured = new Date(context.capturedAt ?? Date.now());
  return {
    capturedDate: `${captured.getFullYear()}-${pad(captured.getMonth() + 1)}-${pad(captured.getDate())}`,
    capturedTime: `${pad(captured.getHours())}:${pad(captured.getMinutes())}`,
    capturedWeekday: WEEKDAYS[captured.getDay()],
    capturedJalali: jalaliAnchor(captured),
    language: context.language ?? 'en',
  };
}

/**
 * Re-encodes the screenshot smaller for upload.
 *
 * Falls back to the bytes the pipeline already prepared: a failure here is not
 * worth losing the analysis over, only some bandwidth.
 */
async function imageForUpload(
  uri: string,
  context: AnalysisContext
): Promise<{ base64: string; mimeType: string }> {
  try {
    const manipulator = ImageManipulator.manipulate(uri);
    const rendered = await manipulator.renderAsync();
    const longestEdge = Math.max(rendered.width, rendered.height);

    if (longestEdge > CLOUD_MAX_EDGE) {
      const scale = CLOUD_MAX_EDGE / longestEdge;
      manipulator.resize({
        width: Math.round(rendered.width * scale),
        height: Math.round(rendered.height * scale),
      });
    }

    const resized = longestEdge > CLOUD_MAX_EDGE ? await manipulator.renderAsync() : rendered;
    const saved = await resized.saveAsync({
      format: SaveFormat.JPEG,
      compress: CLOUD_QUALITY,
      base64: true,
    });
    if (saved.base64) return { base64: saved.base64, mimeType: 'image/jpeg' };
  } catch (error) {
    log.debug('ai', `could not shrink for upload, sending as prepared: ${String(error)}`);
  }

  if (!context.base64) {
    throw new PermanentAIError('No image bytes to send for online analysis');
  }
  return { base64: context.base64, mimeType: context.mimeType ?? 'image/jpeg' };
}

/** Pulls the model's JSON out of a `generateContent` response. */
function readJsonPart(payload: unknown): unknown {
  const body = (payload ?? {}) as Record<string, any>;
  const candidate = body.candidates?.[0];

  if (!candidate) {
    // A prompt rejected outright comes back with no candidates at all.
    const blocked = body.promptFeedback?.blockReason;
    throw new PermanentAIError(
      blocked ? `Gemini refused this screenshot (${blocked})` : 'Gemini returned no candidates'
    );
  }

  // Hitting the token ceiling truncates the JSON, so it would never parse.
  if (candidate.finishReason && !['STOP', 'MAX_TOKENS'].includes(candidate.finishReason)) {
    throw new PermanentAIError(`Gemini stopped early (${candidate.finishReason})`);
  }

  const text = (candidate.content?.parts ?? [])
    .map((part: { text?: string }) => part.text ?? '')
    .join('')
    .trim();

  if (!text) throw new PermanentAIError('Gemini returned an empty response');

  try {
    return JSON.parse(text);
  } catch {
    // Structured output should make this impossible; a truncated reply is the
    // one way it happens, and retrying a different screenshot size can help.
    throw new TransientAIError('Gemini returned text that is not valid JSON');
  }
}

function describeHttpFailure(status: number, body: string): Error {
  const detail = body.slice(0, 300);

  if (status === 429) {
    return new TransientAIError(`Metis rate limited this key (429): ${detail}`, 20_000);
  }
  if (status >= 500) {
    return new TransientAIError(`Metis returned ${status}: ${detail}`, 10_000);
  }
  if (status === 401 || status === 403) {
    return new PermanentAIError(`Metis rejected the key (${status}): ${detail}`);
  }
  if (status === 404) {
    return new PermanentAIError(
      `Metis has no "${config.metisModel}" on this key (404). Enable the model in the Metis panel: ${detail}`
    );
  }
  return new PermanentAIError(`Metis returned ${status}: ${detail}`);
}

/**
 * Gemini, reached through Metis (metisai.ir).
 *
 * Metis mirrors Google's own Gemini REST surface, so this speaks the native
 * `:generateContent` format rather than an OpenAI-shaped wrapper — that is the
 * route Metis documents for this model, and the one that supports
 * `responseSchema`.
 *
 * Unlike the on-phone reader this sends the screenshot off the device, so the
 * privacy pre-check in processingPipeline.ts has to have passed before any
 * caller gets here.
 */
class MetisGeminiService implements ScreenshotAIService {
  readonly name = 'gemini' as const;

  isConfigured(): boolean {
    return metisEndpoint() !== null;
  }

  async analyze(uri: string, context: AnalysisContext = {}): Promise<ScreenshotAnalysis> {
    const step = context.onStep ?? (() => {});
    const endpoint = metisEndpoint();
    if (!endpoint) throw new PermanentAIError('Online analysis is not configured');

    const prompt = promptContextFor(context);
    step('preparing the screenshot for online analysis');
    const image = await imageForUpload(uri, context);
    const kb = Math.round((image.base64.length * 3) / 4 / 1024);
    step(`sending ${kb} KB to ${config.metisModel} via Metis`);

    const payload = await this.post(endpoint, {
      systemInstruction: { parts: [{ text: SYSTEM_INSTRUCTION }] },
      contents: [
        {
          role: 'user',
          parts: [
            { text: buildUserPrompt(prompt) },
            { inlineData: { mimeType: image.mimeType, data: image.base64 } },
          ],
        },
      ],
      generationConfig: {
        responseMimeType: 'application/json',
        responseSchema: GEMINI_ANALYSIS_SCHEMA,
        // Extraction, not writing: the same screenshot should read the same way
        // every time it is analysed.
        temperature: 0,
        maxOutputTokens: 2048,
      },
    });

    const analysis = normalizeAnalysis(readJsonPart(payload), 'gemini');
    step(`online analysis: ${analysis.title}`);
    step(
      `found ${analysis.entities.dates?.length ?? 0} date(s), ` +
        `${analysis.entities.times?.length ?? 0} time(s), ` +
        `${analysis.entities.locations?.length ?? 0} place(s)`
    );
    log.debug('ai', `gemini → ${analysis.category}/${analysis.likelyIntent ?? 'unknown'}`);
    return analysis;
  }

  private async post(
    endpoint: NonNullable<ReturnType<typeof metisEndpoint>>,
    body: unknown
  ): Promise<unknown> {
    const abort = new AbortController();
    const timer = setTimeout(() => abort.abort(), REQUEST_TIMEOUT_MS);

    let response: Response;
    try {
      response = await fetch(endpoint.url, {
        method: 'POST',
        headers: endpoint.headers,
        body: JSON.stringify(body),
        signal: abort.signal,
      });
    } catch (error) {
      // A dropped connection or a timeout: worth another try later.
      const reason = abort.signal.aborted ? 'timed out' : String(error);
      throw new TransientAIError(`Could not reach Metis (${reason})`);
    } finally {
      clearTimeout(timer);
    }

    if (!response.ok) {
      throw describeHttpFailure(response.status, await response.text().catch(() => ''));
    }

    try {
      return await response.json();
    } catch {
      throw new TransientAIError('Metis returned a response that is not JSON');
    }
  }
}

export const metisGeminiService: ScreenshotAIService = new MetisGeminiService();
