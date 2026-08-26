import type { Language, ScreenshotAnalysis } from '@/types';

import { config } from '@/services/config';
import { log } from '@/services/logger';
import { prepareForAnalysis } from '@/services/screenshots/imagePreparation';

import { normalizeAnalysis, SCREENSHOT_ANALYSIS_SCHEMA } from './analysisSchema';
import {
  PermanentAIError,
  TransientAIError,
  type AnalysisContext,
  type ScreenshotAIService,
} from './types';

const REQUEST_TIMEOUT_MS = 60_000;
// 3.7-flash exists but was returning sustained 503s when this was wired up;
// 3.6-flash is the one Google's own retirement notice points new keys at.
// Override with EXPO_PUBLIC_GEMINI_MODEL rather than editing this.
const DEFAULT_MODEL = 'gemini-3.6-flash';
const API_ROOT = 'https://generativelanguage.googleapis.com/v1beta/models';

const SYSTEM_PROMPT = `You read a single phone screenshot and return structured information about it.

Recall organises screenshots automatically. The user never labelled this image and will never be asked to — your output is what they see.

Two things matter most:

Intent over classification. A category alone is not actionable. Work out why someone screenshotted this: a product page is usually consider_purchase, a restaurant is visit_later, a chat thread is reply_later, a boarding pass is catch_flight, an article is read_later. Set likelyIntent to an empty string only when the screenshot genuinely gives you nothing to go on.

Read what is actually on screen. Extract prices, dates, times, names, places and URLs from the pixels. Do not invent a price that is not shown or a date that is not written. Resolve relative dates ("tomorrow", "Fri") against the capture timestamp you are given, and emit ISO 8601.

Titles are the name of the thing, not a description of the image: "Sony WH-1000XM6", not "Screenshot of headphones on a shopping site". Keep summaries to one or two plain sentences.

Suggest at most two actions, and only ones that follow from the intent. A saved article does not need a calendar entry.

If the screenshot shows credentials, one-time codes, recovery phrases, card numbers, identity documents or medical records, set category to "other", leave every entity array empty, and use the summary line "Sensitive content — not analysed."`;

/**
 * Only free text the model writes itself gets translated — enum fields
 * (`category`, `likelyIntent`, `suggestedActions[].type`) must stay in
 * English since the app matches on them, and extracted entity values should
 * stay in whatever language they appear on screen rather than being guessed
 * at by the model.
 */
const LANGUAGE_INSTRUCTIONS: Partial<Record<Language, string>> = {
  fa: 'Write "title", "summary", "tags" and every "suggestedActions[].label" in Persian (Farsi). Keep "category", "likelyIntent" and "suggestedActions[].type" as their exact English enum values — never translate those. Leave extracted entity values (people, products, brands, locations) in whatever language they appear on screen.',
};

/**
 * Analyses screenshots by calling Gemini straight from the device.
 *
 * There is no server in this path, which is the point — no endpoint to deploy
 * and nothing to keep running. The cost is that `EXPO_PUBLIC_GEMINI_API_KEY`
 * ships inside the app bundle and can be read by anyone who unzips the APK, so
 * this is a personal-build analyzer. Anything distributed should go back to
 * `visionAIService`, which keeps the key on a server.
 *
 * Results are handed to the processing pipeline, which writes them to SQLite —
 * the image itself never leaves the device except as the one analysis call.
 */
class GeminiScreenshotAIService implements ScreenshotAIService {
  readonly name = 'gemini' as const;

  isConfigured(): boolean {
    return Boolean(config.geminiApiKey);
  }

  async analyze(screenshotUri: string, context: AnalysisContext = {}): Promise<ScreenshotAnalysis> {
    const apiKey = config.geminiApiKey;
    if (!apiKey) {
      throw new PermanentAIError('EXPO_PUBLIC_GEMINI_API_KEY is not configured');
    }

    const image = context.base64
      ? { base64: context.base64, mimeType: context.mimeType ?? 'image/jpeg' }
      : await prepareForAnalysis(screenshotUri);

    const capturedAt = context.capturedAt ?? Date.now();
    // Sent so the model can resolve "tomorrow at 8:35" against the user's own
    // clock rather than UTC.
    const localCaptureTime = new Date(
      capturedAt - new Date().getTimezoneOffset() * 60_000
    ).toISOString();

    const model = config.geminiModel ?? DEFAULT_MODEL;
    const languageInstruction = context.language ? LANGUAGE_INSTRUCTIONS[context.language] : undefined;
    const systemInstruction = languageInstruction
      ? `${SYSTEM_PROMPT}\n\n${languageInstruction}`
      : SYSTEM_PROMPT;

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

    let response: Response;
    try {
      response = await fetch(`${API_ROOT}/${model}:generateContent?key=${apiKey}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          system_instruction: { parts: [{ text: systemInstruction }] },
          contents: [
            {
              role: 'user',
              parts: [
                { inline_data: { mime_type: image.mimeType, data: image.base64 } },
                {
                  text: `This screenshot was captured at ${localCaptureTime} in the user's local time. Resolve any relative dates against it.`,
                },
              ],
            },
          ],
          generationConfig: {
            response_mime_type: 'application/json',
            response_schema: toGeminiSchema(SCREENSHOT_ANALYSIS_SCHEMA),
          },
        }),
        signal: controller.signal,
      });
    } catch (error) {
      // Offline, DNS failure, timeout — all worth another attempt later.
      throw new TransientAIError(
        error instanceof Error ? error.message : 'Network request failed'
      );
    } finally {
      clearTimeout(timeout);
    }

    if (!response.ok) {
      const detail = await response.text().catch(() => '');

      // 429 is the everyday case on the free tier, not an exceptional one: the
      // daily quota runs out and the queue should retry tomorrow, not give up.
      if (response.status === 429 || response.status >= 500) {
        const retryAfter = Number(response.headers.get('retry-after'));
        throw new TransientAIError(
          `Gemini returned ${response.status}`,
          Number.isFinite(retryAfter) ? retryAfter * 1000 : undefined
        );
      }

      throw new PermanentAIError(`Gemini returned ${response.status}: ${detail.slice(0, 200)}`);
    }

    const payload = (await response.json()) as {
      candidates?: { content?: { parts?: { text?: string }[] } }[];
    };

    // A safety block comes back as a 200 with no candidate parts rather than an
    // error status, so an empty response is the refusal path.
    const text = payload.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!text) {
      throw new PermanentAIError('Gemini returned no analysis');
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      throw new PermanentAIError('Gemini returned malformed JSON');
    }

    log.debug('ai', `analyzed ${context.assetId ?? screenshotUri}`);
    // Tagged 'vision' rather than 'gemini': the stored `source` records that a
    // real model saw the image, not which vendor served it.
    return normalizeAnalysis(parsed, 'vision');
  }
}

/**
 * Rewrites the shared JSON Schema into the dialect Gemini's `response_schema`
 * accepts — uppercase type names, and no `additionalProperties`.
 *
 * Converting at runtime keeps `SCREENSHOT_ANALYSIS_SCHEMA` the single source of
 * truth instead of adding a third hand-maintained copy of the same shape.
 */
function toGeminiSchema(schema: unknown): unknown {
  if (Array.isArray(schema)) return schema.map(toGeminiSchema);
  if (schema === null || typeof schema !== 'object') return schema;

  const result: Record<string, unknown> = {};

  for (const [key, value] of Object.entries(schema as Record<string, unknown>)) {
    if (key === 'additionalProperties') continue;

    if (key === 'type' && typeof value === 'string') {
      result[key] = value.toUpperCase();
      continue;
    }

    result[key] = toGeminiSchema(value);
  }

  return result;
}

export const geminiAIService: ScreenshotAIService = new GeminiScreenshotAIService();
