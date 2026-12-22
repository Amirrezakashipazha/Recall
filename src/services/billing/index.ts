import bazaarModule from '@modules/bazaar-billing';

import { config } from '@/services/config';
import { keyValueStore } from '@/services/database';
import { civilToDays } from '@/services/datevision/calendar';
import { parts } from '@/services/datevision/resolver';
import { log } from '@/services/logger';

import {
  PRODUCT_IDS,
  cloudAllowance,
  cloudRemaining,
  forcedPlan,
  isFresh,
  planFromPurchases,
  planWhileOffline,
  takeCloudAnalysis,
  takeFreeReminder,
  type CloudUsage,
  type Entitlement,
  type PlanId,
  type ReminderUsage,
} from './plans';

export {
  CLOUD_ANALYSES_PER_MONTH,
  PRODUCT_IDS,
  cloudAllowance,
  type PlanId,
} from './plans';

const ENTITLEMENT_KEY = 'billing.entitlement';
const USAGE_KEY = 'billing.reminders';
const LIMIT_TOLD_KEY = 'billing.limitTold';
const CLOUD_USAGE_KEY = 'billing.cloudAnalyses';

/**
 * Whether plans can be bought at all. While they cannot, nothing is limited:
 * a limit with no way to lift it would only lose reminders.
 */
export const billingAvailable = Boolean(bazaarModule && config.bazaarRsaKey);

/**
 * A plan handed out by `EXPO_PUBLIC_DEV_FORCE_PLAN` instead of being bought.
 *
 * It stands in for a real purchase everywhere, so the app looks and behaves
 * exactly as it does for a subscriber — the plan shows as active, reminders
 * stop being counted, online analysis gets its monthly allowance. That is the
 * point: testing the paid app through a different code path would only prove
 * the different code path works.
 *
 * `null` in a store build, whatever the variable says — that is the line this
 * does not cross. Every other build honours it, the sideloaded APK from
 * `pnpm apk` included, which is the one that matters: paid features are only
 * really tested on a real phone. The Bazaar key can stay in `.env` alongside
 * it, so buying can still be tested too.
 */
export const devForcedPlan: PlanId | null = forcedPlan(config.devForcePlan, config.storeBuild);

if (devForcedPlan) {
  log.warn('billing', `pretending to hold the ${devForcedPlan} plan (EXPO_PUBLIC_DEV_FORCE_PLAN)`);
}

function bazaar() {
  if (!bazaarModule || !config.bazaarRsaKey) throw new Error('Billing is not configured');
  return { billing: bazaarModule, key: config.bazaarRsaKey };
}

const cached = () =>
  keyValueStore.get<Entitlement>(ENTITLEMENT_KEY, { plan: null, checkedAt: 0 });

async function remember(plan: PlanId | null): Promise<void> {
  await keyValueStore.set(ENTITLEMENT_KEY, { plan, checkedAt: Date.now() });
}

/** Asks Bazaar what the user holds now. Also restores a plan after a reinstall. */
export async function refreshPlan(): Promise<PlanId | null> {
  const { billing, key } = bazaar();
  const plan = planFromPurchases(await billing.getSubscriptions(key));
  await remember(plan);
  return plan;
}

/** The current plan, from the last answer if it is recent. Never throws. */
export async function currentPlan(): Promise<PlanId | null> {
  // Before everything else, and before Bazaar is asked: a forced plan is meant
  // to be indistinguishable from a bought one.
  if (devForcedPlan) return devForcedPlan;
  if (!billingAvailable) return null;
  const entitlement = await cached();
  if (isFresh(entitlement, Date.now())) return entitlement.plan;
  try {
    return await refreshPlan();
  } catch (error) {
    log.warn('billing', 'could not ask Bazaar', error);
    return planWhileOffline(entitlement, Date.now());
  }
}

/** Returns `false` when the user backed out of Bazaar's payment screen. */
export async function buyPlan(plan: PlanId): Promise<boolean> {
  const { billing, key } = bazaar();
  try {
    const purchase = await billing.subscribe(key, PRODUCT_IDS[plan]);
    await remember(planFromPurchases([purchase]));
    return true;
  } catch (error) {
    if ((error as { code?: string }).code === 'E_CANCELED') return false;
    log.warn('billing', `could not buy ${plan}`, error);
    // The money may have been taken even so, for example on a lost connection.
    if (await refreshPlan().catch(() => null)) return true;
    throw error;
  }
}

/** The price texts from the Bazaar panel, by product id. */
export async function storePrices(): Promise<Record<string, string>> {
  const { billing, key } = bazaar();
  return billing.getPrices(key, Object.values(PRODUCT_IDS));
}

/** The month of the Persian calendar, which is how users here count months. */
export function monthKey(date = new Date()): string {
  const [year, month] = parts(
    civilToDays(date.getFullYear(), date.getMonth() + 1, date.getDate()),
    'jalali'
  );
  return `${year}-${month}`;
}

/** Whether this screenshot may get an automatic reminder, counting it if free. */
export async function claimAutoReminder(screenshotId: string): Promise<boolean> {
  if (!billingAvailable) return true;

  const usage = await keyValueStore.get<ReminderUsage>(USAGE_KEY, { month: '', ids: [] });
  const next = takeFreeReminder(usage, monthKey(), screenshotId);
  if (next) {
    await keyValueStore.set(USAGE_KEY, next);
    return true;
  }
  return (await currentPlan()) !== null;
}

/** `true` the first time each month, so the user is told about the limit once. */
export async function shouldTellAboutLimit(): Promise<boolean> {
  const month = monthKey();
  if ((await keyValueStore.get<string>(LIMIT_TOLD_KEY, '')) === month) return false;
  await keyValueStore.set(LIMIT_TOLD_KEY, month);
  return true;
}

// ------------------------------------------------- online (Gemini) analyses

export interface CloudAllowance {
  plan: PlanId | null;
  /** Online analyses this plan includes each month. */
  total: number;
  /** Still unspent this month. */
  remaining: number;
}

const cloudUsage = () => keyValueStore.get<CloudUsage>(CLOUD_USAGE_KEY, { month: '', used: 0 });

/**
 * The plan the online allowance is read from.
 *
 * Running from Metro with no Bazaar key, there is no way to hold a plan at all,
 * which would leave online analysis impossible to try. Every built APK takes
 * the normal route instead: either a bought plan, or the one
 * `EXPO_PUBLIC_DEV_FORCE_PLAN` hands it, which `pnpm apk` sets. A store build
 * gets no help of either kind — without billing every user there is free, so
 * nothing is uploaded and nothing is charged.
 */
async function planForCloud(): Promise<PlanId | null> {
  if (!billingAvailable && __DEV__ && !devForcedPlan) return 'monthly';
  return currentPlan();
}

/** What is left of this month's online analyses. Never throws. */
export async function cloudAnalysisAllowance(): Promise<CloudAllowance> {
  const plan = await planForCloud();
  const usage = await cloudUsage();
  return {
    plan,
    total: cloudAllowance(plan),
    remaining: cloudRemaining(usage, monthKey(), plan),
  };
}

/**
 * Spends one online analysis, returning `false` when the month's are gone.
 *
 * Call this only once the request has actually succeeded: a call that never
 * reached Metis was never charged, and must not cost the user an analysis.
 */
export async function claimCloudAnalysis(): Promise<boolean> {
  const plan = await planForCloud();
  const next = takeCloudAnalysis(await cloudUsage(), monthKey(), plan);
  if (!next) return false;
  await keyValueStore.set(CLOUD_USAGE_KEY, next);
  return true;
}
