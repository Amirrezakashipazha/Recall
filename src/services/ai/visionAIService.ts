import type { ScreenshotAnalysis } from '@/types';

import { config } from '@/services/config';
import { log } from '@/services/logger';
import { prepareForAnalysis } from '@/services/screenshots/imagePreparation';

import { normalizeAnalysis } from './analysisSchema';
import {
  PermanentAIError,
  TransientAIError,
  type AnalysisContext,
  type ScreenshotAIService,
} from './types';

const REQUEST_TIMEOUT_MS = 60_000;

/**
 * Real image analysis.
 *
 * The model call happens in Recall's own endpoint, not here: shipping a model
 * API key inside a mobile binary would hand it to anyone who unzips the app.
 * The client's job is to send a compressed screenshot and validate what comes
 * back. See `supabase/functions/analyze-screenshot/index.ts` for the server half.
 */
class VisionScreenshotAIService implements ScreenshotAIService {
  readonly name = 'vision' as const;

  isConfigured(): boolean {
    return Boolean(config.analysisEndpoint);
  }

  async analyze(screenshotUri: string, context: AnalysisContext = {}): Promise<ScreenshotAnalysis> {
    const endpoint = config.analysisEndpoint;
    if (!endpoint) {
      throw new PermanentAIError('EXPO_PUBLIC_RECALL_ANALYSIS_URL is not configured');
    }

    const image = context.base64
      ? { base64: context.base64, mimeType: context.mimeType ?? 'image/jpeg' }
      : await prepareForAnalysis(screenshotUri);

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

    let response: Response;
    try {
      response = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          ...(config.supabaseAnonKey
            ? {
                authorization: `Bearer ${config.supabaseAnonKey}`,
                apikey: config.supabaseAnonKey,
              }
            : {}),
        },
        body: JSON.stringify({
          image: { base64: image.base64, mimeType: image.mimeType },
          capturedAt: context.capturedAt ?? Date.now(),
          // Sent so the model can resolve "tomorrow at 8:35" against the user's
          // own clock rather than UTC.
          timezoneOffsetMinutes: new Date().getTimezoneOffset(),
          language: context.language,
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

      if (response.status === 429 || response.status >= 500) {
        const retryAfter = Number(response.headers.get('retry-after'));
        throw new TransientAIError(
          `Analysis endpoint returned ${response.status}`,
          Number.isFinite(retryAfter) ? retryAfter * 1000 : undefined
        );
      }

      throw new PermanentAIError(
        `Analysis endpoint returned ${response.status}: ${detail.slice(0, 200)}`
      );
    }

    const payload = (await response.json()) as { analysis?: unknown; error?: string };

    if (payload.error) {
      throw new PermanentAIError(payload.error);
    }
    if (!payload.analysis) {
      throw new PermanentAIError('Analysis endpoint returned no analysis');
    }

    log.debug('ai', `analyzed ${context.assetId ?? screenshotUri}`);
    return normalizeAnalysis(payload.analysis, 'vision');
  }
}

export const visionAIService: ScreenshotAIService = new VisionScreenshotAIService();
