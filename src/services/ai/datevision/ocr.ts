/**
 * Offline OCR for screenshots.
 *
 * Android: PaddleOCR PP-OCRv5 (`arabic` pack, which covers Persian and English)
 * running on ONNX Runtime inside `react-native-glyph-ocr`.
 * iOS: the same engine via the `paddleOnIos` build flag, because Apple's Vision
 * framework does not read Persian.
 *
 * The model files are embedded in the app at build time by the config plugin in
 * `app.json`, so this module never touches the network: no model download, no
 * API call, no key.
 */

import { Platform } from 'react-native';
import type { Ocr, OcrResult } from 'react-native-glyph-ocr';

import { log } from '@/services/logger';

type GlyphOcrModule = typeof import('react-native-glyph-ocr');

/**
 * `react-native-glyph-ocr` is a Nitro native module.
 *
 * A module-scope import registers its native binding immediately, which throws
 * on web and takes the whole bundle down before React renders. Requiring it
 * inside the first real OCR call keeps the web preview working.
 */
function glyphOcr(): GlyphOcrModule {
  if (Platform.OS === 'web') {
    throw new Error('On-device OCR is not available on web');
  }

  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return require('react-native-glyph-ocr') as GlyphOcrModule;
}

const OCR_LANGUAGES = ['fa', 'en'];
/** Matches the Python pipeline's `canvas_size=2560`; larger text reads better. */
const MAX_IMAGE_SIDE = 2560;
/** Padding around a cropped line, in pixels, from `retry_clock()` in V4. */
const CROP_PADDING = 4;

export interface OcrLine {
  text: string;
  confidence: number;
  /** Bounding box in source-image pixels, top-left origin. */
  box: { x0: number; y0: number; x1: number; y1: number };
}

export interface OcrPage {
  lines: OcrLine[];
  width: number;
  height: number;
  engine: string;
}

let ocrPromise: Promise<Ocr> | null = null;

function createEngine(engine: 'paddle' | 'vision'): Ocr {
  return glyphOcr().createOcr({
    languages: engine === 'paddle' ? OCR_LANGUAGES : ['en'],
    engine,
    threads: 4,
  });
}

function errorCode(error: unknown): string | undefined {
  if (typeof error === 'object' && error !== null && 'code' in error) {
    const code = (error as { code?: unknown }).code;
    return typeof code === 'string' ? code : undefined;
  }
  return undefined;
}

/**
 * Paddle is the only engine that reads Persian, so it is the default.
 *
 * A build without `paddleOnIos` throws `engine-unavailable` on iOS; falling back
 * to Vision still reads Latin text and digits, just not Persian words.
 */
async function loadEngine(): Promise<Ocr> {
  const paddle = createEngine('paddle');

  try {
    await paddle.prepare();
    log.info('ocr', `PaddleOCR ready (${OCR_LANGUAGES.join('+')})`);
    return paddle;
  } catch (error) {
    if (errorCode(error) !== 'engine-unavailable') throw error;

    log.warn('ocr', 'PaddleOCR is not compiled into this iOS build, falling back to Vision');
    const vision = createEngine('vision');
    await vision.prepare();
    return vision;
  }
}

function engine(): Promise<Ocr> {
  ocrPromise ??= loadEngine().catch((error: unknown) => {
    // Allow a later attempt (e.g. after the user frees storage).
    ocrPromise = null;
    throw error;
  });
  return ocrPromise;
}

/** Loads the models ahead of the first screenshot. Safe to call repeatedly. */
export async function warmUpOcr(): Promise<void> {
  await engine();
}

function toLines(result: OcrResult): OcrLine[] {
  const lines: OcrLine[] = [];

  for (const block of result.blocks) {
    for (const line of block.lines) {
      const text = line.text.trim();
      if (!text) continue;

      const { x, y, width, height } = line.pixelBoundingBox;
      lines.push({
        text,
        confidence: line.confidence,
        box: { x0: x, y0: y, x1: x + width, y1: y + height },
      });
    }
  }

  // The V4 analyser walks the page top-to-bottom.
  return lines.sort((a, b) => a.box.y0 - b.box.y0 || a.box.x0 - b.box.x0);
}

/** Recognizes the whole screenshot, offline. */
export async function recognizeScreenshot(uri: string): Promise<OcrPage> {
  const ocr = await engine();

  const result = await ocr.recognize(uri, {
    output: 'lines',
    recognitionLevel: 'accurate',
    readingOrder: 'blocks',
    maxImageSide: MAX_IMAGE_SIDE,
    minConfidence: 0.3,
    // Screenshots are upright and Persian is RTL; the engine's 180° "is this
    // upside down?" probe can misfire on Arabic script, and the Python
    // reference never rotated a line.
    textlineOrientation: false,
  });

  if (!result.image.width || !result.image.height) {
    throw new Error('OCR returned no image dimensions');
  }

  return {
    lines: toLines(result),
    width: result.image.width,
    height: result.image.height,
    engine: result.engine,
  };
}

/**
 * Re-reads one line, twice, for the malformed-clock retry.
 *
 * V4 used three preprocessing variants of the same crop; the native engine
 * exposes no grayscale/invert hook, so the two passes differ in recognition
 * level instead. `agreedClock()` then applies the original reading rule.
 */
export async function recognizeRegion(
  uri: string,
  box: { x0: number; y0: number; x1: number; y1: number },
  imageWidth?: number
): Promise<{ text: string }[]> {
  const ocr = await engine();

  const x = Math.max(0, box.x0 - CROP_PADDING);
  const y = Math.max(0, box.y0 - CROP_PADDING);
  const right = imageWidth !== undefined ? Math.min(imageWidth, box.x1 + CROP_PADDING) : box.x1 + CROP_PADDING;

  const roi = {
    x,
    y,
    width: Math.max(1, right - x),
    height: Math.max(1, box.y1 - box.y0 + CROP_PADDING * 2),
    unit: 'pixel' as const,
  };

  const readings: { text: string }[] = [];

  for (const level of ['accurate', 'fast'] as const) {
    try {
      const result = await ocr.recognize(uri, {
        roi,
        output: 'lines',
        recognitionLevel: level,
        maxImageSide: 0,
        minConfidence: 0,
        textlineOrientation: false,
      });

      const text = toLines(result)
        .map((line) => line.text)
        .join(' ')
        .trim();

      if (text) readings.push({ text });
    } catch (error) {
      log.warn('ocr', `cropped re-read failed (${level})`, error);
    }
  }

  return readings;
}
