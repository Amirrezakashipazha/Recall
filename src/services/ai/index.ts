import { datevisionLocalAIService } from './datevisionLocalAIService';
import type { ScreenshotAIService } from './types';

export { normalizeAnalysis } from './analysisSchema';
export { PermanentAIError, TransientAIError } from './types';
export type { AnalysisContext, ScreenshotAIService } from './types';

/**
 * The only analyzer is the one on the phone: no screenshot, or anything read
 * from it, is sent to a server. Where the native OCR module is missing,
 * analysis fails visibly instead of falling back to invented results. Expo Go
 * during development is the exception: Metro reads the text (see devOcr.ts).
 */
export function getAIService(): ScreenshotAIService {
  return datevisionLocalAIService;
}
