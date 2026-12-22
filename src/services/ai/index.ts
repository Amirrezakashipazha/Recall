import * as Network from 'expo-network';

import { cloudAnalysisAllowance, claimCloudAnalysis } from '@/services/billing';
import { hasCloudAnalysis } from '@/services/config';
import { log } from '@/services/logger';
import { currentSettings } from '@/store/settingsStore';
import type { DegradedReason, ScreenshotAnalysis } from '@/types';

import { datevisionLocalAIService } from './datevisionLocalAIService';
import { metisGeminiService } from './metisGeminiService';
import { PermanentAIError, TransientAIError, type AnalysisContext } from './types';

export { normalizeAnalysis } from './analysisSchema';
export { PermanentAIError, TransientAIError } from './types';
export type { AnalysisContext, ScreenshotAIService } from './types';
export { datevisionLocalAIService } from './datevisionLocalAIService';
export { metisGeminiService } from './metisGeminiService';

type Route =
  | { kind: 'cloud' }
  | { kind: 'local'; reason: DegradedReason };

async function isOnline(): Promise<boolean> {
  try {
    const state = await Network.getNetworkStateAsync();
    // `isInternetReachable` is undefined on some platforms; fall back to the
    // weaker signal rather than calling a connected phone offline.
    return state.isInternetReachable ?? state.isConnected ?? false;
  } catch {
    return false;
  }
}

/**
 * Which reader this screenshot gets, and why.
 *
 * Online analysis is the accurate one and the paid one, so it wins whenever it
 * is available: the build has an endpoint, the user has not turned it off, the
 * phone is online, and the plan includes analyses that are not yet spent. Every
 * other case falls back to reading on the phone, which is always available and
 * never limited.
 *
 * Checked in this order so the reason is the most useful one. A free user is
 * told that online reading is a paid feature, not that they are "out" of
 * something they never had.
 */
export async function chooseRoute(): Promise<Route> {
  if (!hasCloudAnalysis) return { kind: 'local', reason: 'cloud_unconfigured' };
  if (!currentSettings().cloudAnalysis) return { kind: 'local', reason: 'cloud_off' };

  const allowance = await cloudAnalysisAllowance();
  // Before the network check: no plan means no online reading either way, and
  // "upgrade to read online" is the honest reason even on a dead connection.
  if (allowance.total <= 0) return { kind: 'local', reason: 'free_plan' };

  if (!(await isOnline())) return { kind: 'local', reason: 'offline' };
  if (allowance.remaining <= 0) return { kind: 'local', reason: 'quota' };

  return { kind: 'cloud' };
}

const DEGRADED_STEP: Record<DegradedReason, string> = {
  offline: 'no internet connection — reading this screenshot on the phone instead',
  free_plan: 'online reading needs a plan — reading on the phone',
  quota: "this month's online analyses are used up — reading on the phone instead",
  cloud_failed: 'online analysis failed — reading on the phone instead',
  cloud_off: 'online analysis is off in Settings — reading on the phone',
  cloud_unconfigured: 'no online analysis in this build — reading on the phone',
};

/**
 * Reads one screenshot, online where possible and on the phone otherwise.
 *
 * The single way anything in Recall gets a screenshot analysed. React
 * components never call it — the processing queue and the manual picker do, so
 * analysis survives navigation, backgrounding and app restarts.
 *
 * A result that came from the phone carries `degradedReason`, which is what the
 * "may not be accurate" notice on the detail screen is driven by.
 */
export async function analyzeScreenshot(
  uri: string,
  context: AnalysisContext = {}
): Promise<ScreenshotAnalysis> {
  const step = context.onStep ?? (() => {});
  const route = await chooseRoute();

  if (route.kind === 'cloud') {
    try {
      const analysis = await metisGeminiService.analyze(uri, context);
      // Charged only now. A request that never reached Metis was never paid
      // for, so it must not cost the user one of the month's analyses.
      if (!(await claimCloudAnalysis())) {
        log.warn('ai', 'online analysis succeeded after the allowance ran out');
      }
      return analysis;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      log.warn('ai', `online analysis failed, falling back to the phone: ${message}`);
      step(`online analysis failed: ${message}`);
      return readOnPhone(uri, context, 'cloud_failed');
    }
  }

  return readOnPhone(uri, context, route.reason);
}

async function readOnPhone(
  uri: string,
  context: AnalysisContext,
  reason: DegradedReason
): Promise<ScreenshotAnalysis> {
  const step = context.onStep ?? (() => {});
  step(DEGRADED_STEP[reason]);

  if (!datevisionLocalAIService.isConfigured()) {
    // Nothing can read this screenshot right now. When the only thing missing
    // is the network, say so as a transient failure so the queue tries again
    // once the phone is back online instead of giving up on it.
    if (reason === 'offline' || reason === 'cloud_failed') {
      throw new TransientAIError('No reader available until this phone is back online');
    }
    throw new PermanentAIError('No analyzer is available on this device');
  }

  const analysis = await datevisionLocalAIService.analyze(uri, context);
  return { ...analysis, degradedReason: reason };
}
