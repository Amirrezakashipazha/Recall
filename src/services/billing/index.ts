import bazaarModule from '@modules/bazaar-billing';

import { config } from '@/services/config';
import { keyValueStore } from '@/services/database';
import { civilToDays } from '@/services/datevision/calendar';
import { parts } from '@/services/datevision/resolver';
import { log } from '@/services/logger';

import {
  PRODUCT_IDS,
  isFresh,
  planFromPurchases,
  planWhileOffline,
  takeFreeReminder,
  type Entitlement,
  type PlanId,
  type ReminderUsage,
} from './plans';

export { PRODUCT_IDS, type PlanId } from './plans';

const ENTITLEMENT_KEY = 'billing.entitlement';
const USAGE_KEY = 'billing.reminders';
const LIMIT_TOLD_KEY = 'billing.limitTold';

/**
 * Whether plans can be bought at all. While they cannot, nothing is limited:
 * a limit with no way to lift it would only lose reminders.
 */
export const billingAvailable = Boolean(bazaarModule && config.bazaarRsaKey);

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
function monthKey(date = new Date()): string {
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
