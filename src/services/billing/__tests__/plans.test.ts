import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  FREE_REMINDERS_PER_MONTH,
  isFresh,
  planFromPurchases,
  planWhileOffline,
  takeFreeReminder,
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
