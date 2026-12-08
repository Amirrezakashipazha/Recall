import { Platform } from 'react-native';

import { datevisionAIService } from './datevision/datevisionAIService';
import { mockAIService } from './mockAIService';
import type { ScreenshotAIService } from './types';

export { normalizeAnalysis, SCREENSHOT_ANALYSIS_SCHEMA } from './analysisSchema';
export { datevisionAIService, warmUpDateVision } from './datevision/datevisionAIService';
export { mockAIService } from './mockAIService';
export { PermanentAIError, TransientAIError } from './types';
export type { AnalysisContext, ScreenshotAIService } from './types';

let overrideService: ScreenshotAIService | null = null;

/**
 * Resolves the analyzer for this build.
 *
 * Screenshot analysis is on-device only: there is no endpoint, no API key and
 * no network path to fall back to. The web preview has neither PaddleOCR nor
 * ONNX Runtime, so it keeps the deterministic mock; the mock is also the seam
 * tests override.
 */
export function getAIService(): ScreenshotAIService {
  if (overrideService) return overrideService;
  if (Platform.OS === 'web') return mockAIService;
  return datevisionAIService;
}

/** Test seam — also used by the Settings screen's "use mock analyzer" switch. */
export function setAIServiceOverride(service: ScreenshotAIService | null): void {
  overrideService = service;
}
