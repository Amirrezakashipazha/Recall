import { requireNativeModule } from 'expo';

export interface OcrLine {
  text: string;
  /** 0..100, Tesseract's native confidence. */
  confidence: number;
  /** Pixel box: left, top, right, bottom. */
  box: [number, number, number, number];
}

export interface OcrResult {
  width: number;
  height: number;
  lines: OcrLine[];
}

declare class TesseractOcrNativeModule {
  recognize(imagePath: string, dataDir: string, languages: string): Promise<OcrResult>;
}

/**
 * The native module, or `null` where it was not linked (web, Expo Go, or a
 * binary built before this module existed). Callers degrade instead of crashing.
 */
export function getTesseractOcr(): TesseractOcrNativeModule | null {
  try {
    return requireNativeModule<TesseractOcrNativeModule>('TesseractOcr');
  } catch {
    return null;
  }
}
