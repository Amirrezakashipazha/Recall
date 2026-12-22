/** The rules of the paid plans, kept free of native code so they can be tested. */

/** Must match the subscription ids created in the Cafe Bazaar developer panel. */
export const PRODUCT_IDS = {
  monthly: 'recall_monthly',
  sixMonths: 'recall_6months',
} as const;

export type PlanId = keyof typeof PRODUCT_IDS;

/** Whether a string names a plan, for values that come from outside the code. */
export function isPlanId(value: unknown): value is PlanId {
  // `hasOwn`, not `in`: `in` would accept 'toString' and every other inherited key.
  return typeof value === 'string' && Object.hasOwn(PRODUCT_IDS, value);
}

/**
 * The plan a build hands itself instead of one being bought, from
 * `EXPO_PUBLIC_DEV_FORCE_PLAN`, or `null` for a free user.
 *
 * `storeBuild` is what keeps this honest: a build headed for Cafe Bazaar or
 * Google Play gets no plan whatever the variable says. Everything else — the
 * dev client and the sideloaded APK from `pnpm apk` — honours it, because
 * trying the paid features on a real phone is the whole point, and a
 * sideloaded APK is not something a stranger installs.
 */
export function forcedPlan(value: unknown, storeBuild: boolean): PlanId | null {
  if (storeBuild) return null;
  return isPlanId(value) ? value : null;
}

export const FREE_REMINDERS_PER_MONTH = 5;

/** How long a Bazaar answer is used without asking again. */
const FRESH_MS = 24 * 3_600_000;
/** How long a subscription is still honoured while Bazaar cannot be asked. */
const GRACE_MS = 7 * 24 * 3_600_000;

/** The last answer Bazaar gave about this user. */
export interface Entitlement {
  plan: PlanId | null;
  checkedAt: number;
}

export interface ReminderUsage {
  month: string;
  /** Screenshots already given an automatic reminder this month. */
  ids: string[];
}

export function planFromPurchases(
  purchases: { productId: string; active: boolean }[]
): PlanId | null {
  const owns = (plan: PlanId) =>
    purchases.some((p) => p.active && p.productId === PRODUCT_IDS[plan]);
  return owns('sixMonths') ? 'sixMonths' : owns('monthly') ? 'monthly' : null;
}

export function isFresh(entitlement: Entitlement, now: number): boolean {
  const age = now - entitlement.checkedAt;
  // A negative age means the clock was moved back.
  return age >= 0 && age < FRESH_MS;
}

export function planWhileOffline(entitlement: Entitlement, now: number): PlanId | null {
  const age = now - entitlement.checkedAt;
  return age >= 0 && age < GRACE_MS ? entitlement.plan : null;
}

/** Counts one free reminder, or returns `null` when the month's are used up. */
export function takeFreeReminder(
  usage: ReminderUsage,
  month: string,
  screenshotId: string
): ReminderUsage | null {
  const ids = usage.month === month ? usage.ids : [];
  // Analysing the same screenshot again does not cost a second reminder.
  if (ids.includes(screenshotId)) return { month, ids };
  return ids.length < FREE_REMINDERS_PER_MONTH ? { month, ids: [...ids, screenshotId] } : null;
}

// ------------------------------------------------- online (Gemini) analyses

/**
 * Online analyses included each month, by plan.
 *
 * Online analysis is the paid feature: free users get none of it and read every
 * screenshot on the phone instead. That is also what keeps the economics
 * simple — a user who never pays never costs anything to serve.
 *
 * Unlike reminders, this is capped even when `billingAvailable` is false: every
 * online analysis is paid for in real money whether or not the user could have
 * bought a plan. Reading on the phone stays unlimited, so having none of these
 * costs accuracy, never access.
 */
export const CLOUD_ANALYSES_PER_MONTH: Record<'free' | PlanId, number> = {
  free: 0,
  monthly: 50,
  sixMonths: 50,
};

/** How many online analyses this month's plan includes. */
export function cloudAllowance(plan: PlanId | null): number {
  return CLOUD_ANALYSES_PER_MONTH[plan ?? 'free'];
}

export interface CloudUsage {
  month: string;
  /** Online analyses already spent this month. */
  used: number;
}

export function cloudRemaining(usage: CloudUsage, month: string, plan: PlanId | null): number {
  const used = usage.month === month ? usage.used : 0;
  return Math.max(0, cloudAllowance(plan) - used);
}

/**
 * Spends one online analysis, or returns `null` when the month's are gone.
 *
 * Counted per call rather than per screenshot: analysing the same screenshot
 * again really does send a second request, and that is really charged.
 */
export function takeCloudAnalysis(
  usage: CloudUsage,
  month: string,
  plan: PlanId | null
): CloudUsage | null {
  const used = usage.month === month ? usage.used : 0;
  return used < cloudAllowance(plan) ? { month, used: used + 1 } : null;
}
