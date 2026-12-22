import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  CLOUD_ANALYSES_PER_MONTH,
  FREE_REMINDERS_PER_MONTH,
  cloudAllowance,
  cloudRemaining,
  forcedPlan,
  isFresh,
  isPlanId,
  planFromPurchases,
  planWhileOffline,
  takeCloudAnalysis,
  takeFreeReminder,
  type CloudUsage,
  type ReminderUsage,
} from '../plans';

const DAY = 24 * 3_600_000;

test('only an active Recall subscription is a plan', () => {
  assert.equal(planFromPurchases([]), null);
  assert.equal(planFromPurchases([{ productId: 'other', active: true }]), null);
  assert.equal(planFromPurchases([{ productId: 'recall_monthly', active: false }]), null);
  assert.equal(planFromPurchases([{ productId: 'recall_monthly', active: true }]), 'monthly');
  assert.equal(planFromPurchases([{ productId: 'recall_6months', active: true }]), 'sixMonths');
});

test('a Bazaar answer is fresh for a day and honoured for a week offline', () => {
  const entitlement = { plan: 'monthly' as const, checkedAt: 100 * DAY };
  assert.equal(isFresh(entitlement, 100 * DAY + 1), true);
  assert.equal(isFresh(entitlement, 101 * DAY), false);
  assert.equal(planWhileOffline(entitlement, 106 * DAY), 'monthly');
  assert.equal(planWhileOffline(entitlement, 107 * DAY), null);
  // Moving the clock back does not stretch it.
  assert.equal(isFresh(entitlement, 99 * DAY), false);
  assert.equal(planWhileOffline(entitlement, 99 * DAY), null);
});

test('free reminders run out, and return the next month', () => {
  let usage: ReminderUsage = { month: '', ids: [] };
  for (let i = 0; i < FREE_REMINDERS_PER_MONTH; i++) {
    usage = takeFreeReminder(usage, '1405-9', `s${i}`)!;
  }
  assert.equal(takeFreeReminder(usage, '1405-9', 'new'), null);
  assert.equal(takeFreeReminder(usage, '1405-9', 's0')?.ids.length, FREE_REMINDERS_PER_MONTH);
  assert.deepEqual(takeFreeReminder(usage, '1405-10', 'new'), { month: '1405-10', ids: ['new'] });
});

test('online analysis is a paid feature: the free plan gets none at all', () => {
  assert.equal(cloudAllowance(null), 0);
  assert.equal(cloudAllowance('monthly'), 50);
  assert.equal(cloudAllowance('sixMonths'), 50);
  // Both paid plans buy the same thing; only the period differs.
  assert.equal(CLOUD_ANALYSES_PER_MONTH.monthly, CLOUD_ANALYSES_PER_MONTH.sixMonths);
});

test('a free user can never spend an online analysis', () => {
  const fresh: CloudUsage = { month: '', used: 0 };
  assert.equal(cloudRemaining(fresh, '1405-9', null), 0);
  assert.equal(takeCloudAnalysis(fresh, '1405-9', null), null);
  // Not even in a new month — there is nothing to reset to.
  assert.equal(takeCloudAnalysis(fresh, '1405-10', null), null);
});

test('a subscriber’s online analyses run out and come back the next month', () => {
  let usage: CloudUsage = { month: '', used: 0 };
  for (let i = 0; i < 50; i++) {
    assert.equal(cloudRemaining(usage, '1405-9', 'monthly'), 50 - i);
    usage = takeCloudAnalysis(usage, '1405-9', 'monthly')!;
  }
  assert.equal(cloudRemaining(usage, '1405-9', 'monthly'), 0);
  assert.equal(takeCloudAnalysis(usage, '1405-9', 'monthly'), null);

  // The next Persian month starts the count again.
  assert.equal(cloudRemaining(usage, '1405-10', 'monthly'), 50);
  assert.deepEqual(takeCloudAnalysis(usage, '1405-10', 'monthly'), { month: '1405-10', used: 1 });
});

test('subscribing mid-month opens the allowance up from nothing', () => {
  const usage: CloudUsage = { month: '1405-9', used: 0 };
  assert.equal(takeCloudAnalysis(usage, '1405-9', null), null);
  assert.equal(cloudRemaining(usage, '1405-9', 'monthly'), 50);
  assert.deepEqual(takeCloudAnalysis(usage, '1405-9', 'monthly'), { month: '1405-9', used: 1 });
});

test('a lapsed subscription takes the allowance away without going negative', () => {
  const usage: CloudUsage = { month: '1405-9', used: 50 };
  assert.equal(cloudRemaining(usage, '1405-9', null), 0);
  assert.equal(takeCloudAnalysis(usage, '1405-9', null), null);
});

test('only a real plan name is a plan', () => {
  assert.equal(isPlanId('monthly'), true);
  assert.equal(isPlanId('sixMonths'), true);
  // A typo, or a leftover value, must leave the user free rather than throw.
  assert.equal(isPlanId('yearly'), false);
  assert.equal(isPlanId(''), false);
  assert.equal(isPlanId(undefined), false);
  // Inherited object keys are not plans either.
  assert.equal(isPlanId('toString'), false);
});

test('a forced plan is honoured everywhere except a store build', () => {
  // What `pnpm apk` builds: the paid app, without a purchase.
  assert.equal(forcedPlan('monthly', false), 'monthly');
  assert.equal(forcedPlan('sixMonths', false), 'sixMonths');
  // What `pnpm apk:prod` and the EAS production profile build: never a plan,
  // whatever was left in .env. This is the one that must not regress.
  assert.equal(forcedPlan('monthly', true), null);
  assert.equal(forcedPlan('sixMonths', true), null);
  // Unset, or a value that is not a plan, leaves the user free.
  assert.equal(forcedPlan(undefined, false), null);
  assert.equal(forcedPlan('', false), null);
  assert.equal(forcedPlan('yearly', false), null);
});
