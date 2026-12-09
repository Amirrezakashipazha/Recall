import { config, hasCloudAnalysis, hasDatevision, hasDirectAnalysis } from '@/services/config';
import { log } from '@/services/logger';

import { datevisionAIService } from './datevisionAIService';
import { datevisionLocalAIService } from './datevisionLocalAIService';
import { geminiAIService } from './geminiAIService';
import { mockAIService } from './mockAIService';
import type { ScreenshotAIService } from './types';
import { visionAIService } from './visionAIService';

export { datevisionAIService } from './datevisionAIService';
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
 * Priority: the DateVision model API (own server, no key on the device), then
 * Recall's Supabase analysis endpoint, then direct Gemini. The server-backed
 * analyzers keep model keys off the device, so a configured endpoint always
 * beats a key-in-the-bundle path.
 */
export function getAIService(): ScreenshotAIService {
  if (overrideService) return overrideService;
  if (hasDatevision && datevisionAIService.isConfigured()) return datevisionAIService;
  if (hasCloudAnalysis && visionAIService.isConfigured()) return visionAIService;
  if (hasDirectAnalysis && geminiAIService.isConfigured()) return geminiAIService;
  if (!config.forceMockAI && datevisionLocalAIService.isConfigured()) return datevisionLocalAIService;
  return mockAIService;
}

/** Test seam — also used by the Settings screen's "use mock analyzer" switch. */
export function setAIServiceOverride(service: ScreenshotAIService | null): void {
  overrideService = service;
  log.info('ai', `analyzer override set to ${service?.name ?? 'none'}`);
}
