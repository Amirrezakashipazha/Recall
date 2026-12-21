/** The rules of the paid plans, kept free of native code so they can be tested. */

/** Must match the subscription ids created in the Cafe Bazaar developer panel. */
export const PRODUCT_IDS = {
  monthly: 'recall_monthly',
  sixMonths: 'recall_6months',
} as const;

export type PlanId = keyof typeof PRODUCT_IDS;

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
