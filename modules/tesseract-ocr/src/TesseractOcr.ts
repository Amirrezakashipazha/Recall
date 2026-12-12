import { requireNativeModule } from 'expo';

import type { OcrLine } from '@/services/datevision/mergePersian';

export interface OcrResult {
  width: number;
  height: number;
  /** The lines of each reading, in the order the languages were given. */
  readings: OcrLine[][];
}

declare class TesseractOcrNativeModule {
  recognize(imagePath: string, dataDir: string, languages: string[]): Promise<OcrResult>;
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
