import type { Language, ScreenshotAnalysis } from '@/types';

import type { OcrPage } from './datevision/ocr';

export interface AnalysisContext {
  /** Platform asset id — lets a deterministic mock stay stable per screenshot. */
  assetId?: string;
  width?: number;
  height?: number;
  /** Epoch ms the screenshot was captured; used to resolve relative dates. */
  capturedAt?: number;
  fileName?: string | null;
  /** Already-compressed image bytes, when a caller needs them. */
  base64?: string;
  mimeType?: string;
  /** The app's selected language — free-text output should be written in it. */
  language?: Language;
  /**
   * The untouched screenshot, as a `file://` (or `content://`) URI.
   *
   * OCR reads this rather than the downscaled copy kept for storage: 1568px is
   * a good thumbnail, but it costs character accuracy on dense chat text.
   */
  originalUri?: string;
  /**
   * OCR already run for this screenshot.
   *
   * The pipeline reads the text once — for the privacy scanner and the
   * analyzer — instead of paying for a second pass over the same pixels.
   */
  ocrPage?: OcrPage;
}

/**
 * The only way anything in Recall talks to an image model.
 *
 * React components never call this — the processing queue does, so analysis
 * survives navigation, backgrounding and app restarts.
 */
export interface ScreenshotAIService {
  readonly name: 'mock' | 'datevision';
  /** `true` when the service can run; the offline analyzer always can. */
  isConfigured(): boolean;
  analyze(screenshotUri: string, context?: AnalysisContext): Promise<ScreenshotAnalysis>;
}

/** Thrown for failures worth retrying later (memory pressure, transient I/O). */
export class TransientAIError extends Error {
  constructor(
    message: string,
    readonly retryAfterMs?: number
  ) {
    super(message);
    this.name = 'TransientAIError';
  }
}

/** Thrown when retrying cannot help (bad image, missing models, misconfiguration). */
export class PermanentAIError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PermanentAIError';
  }
}
