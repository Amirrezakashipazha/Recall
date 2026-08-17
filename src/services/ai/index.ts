import { hasCloudAnalysis } from '@/services/config';
import { log } from '@/services/logger';

import { mockAIService } from './mockAIService';
import type { ScreenshotAIService } from './types';
import { visionAIService } from './visionAIService';

export { normalizeAnalysis, SCREENSHOT_ANALYSIS_SCHEMA } from './analysisSchema';
export { mockAIService } from './mockAIService';
export { PermanentAIError, TransientAIError } from './types';
export type { AnalysisContext, ScreenshotAIService } from './types';
export { visionAIService } from './visionAIService';

let overrideService: ScreenshotAIService | null = null;

/**
 * Resolves the analyzer for this build.
 *
 * The mock is the default so the zero-input flow can be demonstrated on a fresh
 * checkout with no keys, no backend and no network.
 */
export function getAIService(): ScreenshotAIService {
  if (overrideService) return overrideService;
  return hasCloudAnalysis && visionAIService.isConfigured() ? visionAIService : mockAIService;
}

/** Test seam — also used by the Settings screen's "use mock analyzer" switch. */
export function setAIServiceOverride(service: ScreenshotAIService | null): void {
  overrideService = service;
  log.info('ai', `analyzer override set to ${service?.name ?? 'none'}`);
}
