import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { PostpaidDue } from './api-client';
import {
  POSTPAID_DUE_POLL_MS,
  postpaidDueEqual,
  shouldSyncPostpaidDueToSession,
} from './postpaid-due';

function sample(over: Partial<PostpaidDue> = {}): PostpaidDue {
  return {
    centerId: 'center-1',
    amount: 1500,
    invoiceIds: ['inv-a', 'inv-b'],
    periodLabels: ['Nov 2026'],
    inPaymentWindow: true,
    frozen: false,
    pendingPaymentRequest: false,
    message: 'Pay by the 5th',
    upiId: 'pay@upi',
    ...over,
  };
}

test('poll interval is 5 minutes (not a hot loop)', () => {
  assert.equal(POSTPAID_DUE_POLL_MS, 300_000);
});

test('postpaidDueEqual treats identical values as equal even across new objects', () => {
  const a = sample();
  const b = sample();
  assert.notEqual(a, b);
  assert.equal(postpaidDueEqual(a, b), true);
  assert.equal(postpaidDueEqual(a, a), true);
  assert.equal(postpaidDueEqual(null, null), true);
  assert.equal(postpaidDueEqual(undefined, undefined), true);
});

test('postpaidDueEqual detects meaningful field changes', () => {
  const base = sample();
  assert.equal(postpaidDueEqual(base, sample({ amount: 2000 })), false);
  assert.equal(postpaidDueEqual(base, sample({ frozen: true })), false);
  assert.equal(postpaidDueEqual(base, sample({ inPaymentWindow: false })), false);
  assert.equal(postpaidDueEqual(base, sample({ pendingPaymentRequest: true })), false);
  assert.equal(postpaidDueEqual(base, sample({ frozenReason: 'Unpaid' })), false);
  assert.equal(postpaidDueEqual(base, sample({ message: 'Other' })), false);
  assert.equal(postpaidDueEqual(base, sample({ upiId: 'other@upi' })), false);
  assert.equal(postpaidDueEqual(base, sample({ invoiceIds: ['inv-a'] })), false);
  assert.equal(postpaidDueEqual(base, sample({ periodLabels: ['Dec 2026'] })), false);
  assert.equal(postpaidDueEqual(base, null), false);
  assert.equal(postpaidDueEqual(null, base), false);
});

test('shouldSyncPostpaidDueToSession blocks the old infinite session-write loop', () => {
  let sessionDue: PostpaidDue | undefined = sample();
  let writes = 0;

  // Simulate 200 identical API responses (new object each time) — must NOT rewrite session.
  for (let i = 0; i < 200; i++) {
    const fetched = sample();
    if (shouldSyncPostpaidDueToSession(sessionDue, fetched)) {
      sessionDue = fetched;
      writes += 1;
    }
  }
  assert.equal(writes, 0, 'identical invoice-due payloads must not keep rewriting session');

  // A real change still syncs once.
  const changed = sample({ amount: 9999, frozen: true });
  assert.equal(shouldSyncPostpaidDueToSession(sessionDue, changed), true);
  sessionDue = changed;
  writes += 1;
  assert.equal(shouldSyncPostpaidDueToSession(sessionDue, sample({ amount: 9999, frozen: true })), false);
  assert.equal(writes, 1);
});

test('shouldSyncPostpaidDueToSession ignores empty next payloads', () => {
  assert.equal(shouldSyncPostpaidDueToSession(sample(), null), false);
  assert.equal(shouldSyncPostpaidDueToSession(undefined, undefined), false);
  assert.equal(shouldSyncPostpaidDueToSession(undefined, sample()), true);
});
