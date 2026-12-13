import type { PostpaidDue } from '@/lib/api-client';

/** Billing banner refresh — rare enough for due/freeze UX, not a hot poll. */
export const POSTPAID_DUE_POLL_MS = 5 * 60_000;

/**
 * Compare the fields that affect banners / upload guards.
 * Used so session writes only happen when values actually change — otherwise
 * setSession → session_changed → refetch → infinite API storm.
 */
export function postpaidDueEqual(a?: PostpaidDue | null, b?: PostpaidDue | null): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return (
    a.amount === b.amount &&
    a.frozen === b.frozen &&
    a.inPaymentWindow === b.inPaymentWindow &&
    !!a.pendingPaymentRequest === !!b.pendingPaymentRequest &&
    (a.frozenReason || '') === (b.frozenReason || '') &&
    (a.message || '') === (b.message || '') &&
    (a.upiId || '') === (b.upiId || '') &&
    (a.invoiceIds || []).join('|') === (b.invoiceIds || []).join('|') &&
    (a.periodLabels || []).join('|') === (b.periodLabels || []).join('|')
  );
}

/** True when a freshly fetched due should be written into the session store. */
export function shouldSyncPostpaidDueToSession(
  current?: PostpaidDue | null,
  next?: PostpaidDue | null,
): boolean {
  if (!next) return false;
  return !postpaidDueEqual(current, next);
}
