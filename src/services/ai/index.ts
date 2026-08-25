import { hasCloudAnalysis, hasDirectAnalysis } from '@/services/config';
import { log } from '@/services/logger';

import { geminiAIService } from './geminiAIService';
import { mockAIService } from './mockAIService';
import type { ScreenshotAIService } from './types';
import { visionAIService } from './visionAIService';

export { normalizeAnalysis, SCREENSHOT_ANALYSIS_SCHEMA } from './analysisSchema';
export { geminiAIService } from './geminiAIService';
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
 *
 * The server-backed analyzer wins when both are configured: it keeps the model
 * key off the device, so a build that has an endpoint should always use it.
 */
export function getAIService(): ScreenshotAIService {
  if (overrideService) return overrideService;
  if (hasCloudAnalysis && visionAIService.isConfigured()) return visionAIService;
  if (hasDirectAnalysis && geminiAIService.isConfigured()) return geminiAIService;
  return mockAIService;
}

/** Test seam — also used by the Settings screen's "use mock analyzer" switch. */
export function setAIServiceOverride(service: ScreenshotAIService | null): void {
  overrideService = service;
  log.info('ai', `analyzer override set to ${service?.name ?? 'none'}`);
}
