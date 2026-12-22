import type { Language, ScreenshotAnalysis } from '@/types';

export interface AnalysisContext {
  /** Platform asset id. */
  assetId?: string;
  width?: number;
  height?: number;
  /** Epoch ms the screenshot was captured; used to resolve relative dates. */
  capturedAt?: number;
  fileName?: string | null;
  /** Already-compressed image bytes, so the pipeline only prepares them once. */
  base64?: string;
  mimeType?: string;
  /** The app's selected language — free-text output should be written in it. */
  language?: Language;
  /** Receives a line per stage, shown in the screenshot's processing log. */
  onStep?: (message: string) => void;
}

/**
 * The only way anything in Recall talks to an image model.
 *
 * React components never call this — the processing queue does, so analysis
 * survives navigation, backgrounding and app restarts.
 */
export interface ScreenshotAIService {
  readonly name: 'datevision' | 'gemini';
  /** `true` when the service is configured and reachable enough to try. */
  isConfigured(): boolean;
  analyze(screenshotUri: string, context?: AnalysisContext): Promise<ScreenshotAnalysis>;
}

/** Thrown for failures worth retrying later (offline, 5xx, rate limits). */
export class TransientAIError extends Error {
  constructor(message: string, readonly retryAfterMs?: number) {
    super(message);
    this.name = 'TransientAIError';
  }
}

/** Thrown when retrying cannot help (bad image, refusal, malformed config). */
export class PermanentAIError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PermanentAIError';
  }
}
