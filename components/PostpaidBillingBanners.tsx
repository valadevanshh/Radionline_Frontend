'use client';

/**
 * Postpaid monthly payment window (days 1–5 IST) + frozen-centre banner.
 * Reuses PaymentQrModal from WalletCard (same UPI QR + Payment done flow).
 */
import React, { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, Snowflake } from 'lucide-react';
import { ApiClient, apiErrorMessage, type PostpaidDue } from '@/lib/api-client';
import { useSession } from '@/lib/access';
import { RadiologyStore } from '@/lib/radiology-store';
import { PaymentQrModal } from '@/components/WalletCard';
import { toast } from '@/components/ui/Toast';
import {
  POSTPAID_DUE_POLL_MS,
  postpaidDueEqual,
  shouldSyncPostpaidDueToSession,
} from '@/lib/postpaid-due';

export default function PostpaidBillingBanners() {
  const session = useSession();
  const [due, setDue] = useState<PostpaidDue | null>(null);
  const [payOpen, setPayOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  const centerId = session?.role === 'CENTER' ? session.centerId : null;

  const load = useCallback(async () => {
    if (!centerId) {
      setDue(null);
      return;
    }
    try {
      const d = await ApiClient.getCenterInvoiceDue(centerId);
      setDue((prev) => (postpaidDueEqual(prev, d) ? prev : d));
      // Keep session.postpaidDue in sync for upload/view guards — only when values change,
      // otherwise setSession → session_changed → this effect → infinite API storm.
      const s = RadiologyStore.getSession();
      if (s && s.role === 'CENTER' && shouldSyncPostpaidDueToSession(s.postpaidDue as PostpaidDue | undefined, d)) {
        RadiologyStore.setSession({ ...s, postpaidDue: d });
      }
    } catch {
      const cached = RadiologyStore.getSession()?.postpaidDue as PostpaidDue | undefined;
      setDue((prev) => prev ?? cached ?? null);
    }
  }, [centerId]);

  useEffect(() => {
    load();
    const t = setInterval(load, POSTPAID_DUE_POLL_MS);
    const onVis = () => {
      if (document.visibilityState === 'visible') load();
    };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      clearInterval(t);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [load]);

  if (!session || session.role !== 'CENTER' || !due) return null;

  const showDue = !!(due.inPaymentWindow && due.amount > 0);
  const showFrozen = !!due.frozen;
  if (!showDue && !showFrozen) return null;

  const pay = async (reference: string) => {
    if (!centerId) return;
    setBusy(true);
    try {
      await ApiClient.requestWalletTopup(centerId, due.amount, reference || undefined, {
        purpose: 'INVOICE_PAYMENT',
        invoiceIds: due.invoiceIds,
      });
      toast.success('Payment marked as done. Waiting for Super Admin approval.');
      setPayOpen(false);
      load();
    } catch (e) {
      toast.error(apiErrorMessage(e, 'Could not submit payment'));
      throw e;
    } finally {
      setBusy(false);
    }
  };

  const months = (due.periodLabels || []).join(', ') || 'prior months';
  const msg =
    due.message ||
    `₹${due.amount} due for ${months}. Pay by 5 ${months} to avoid account freeze — uploads and reports will be blocked from the 6th.`;

  return (
    <>
      {showFrozen && (
        <div
          data-testid="centre-frozen-banner"
          className="w-full border-b border-rose-300 bg-rose-100 px-3 py-1.5 text-rose-950"
        >
          <div className="flex items-center gap-2 text-xs sm:text-sm font-semibold min-w-0">
            <Snowflake className="w-3.5 h-3.5 shrink-0" />
            <button
              type="button"
              className="min-w-0 flex-1 text-left truncate"
              title={
                [
                  due.frozenReason ? `Reason: ${due.frozenReason}` : 'Centre frozen',
                  due.amount > 0 ? `Pending ₹${due.amount.toLocaleString('en-IN')}` : null,
                  'Upload and report viewing are disabled until payment is approved or Super Admin activates the centre.',
                ]
                  .filter(Boolean)
                  .join(' · ')
              }
              onClick={() => {
                const detail = [
                  due.frozenReason ? `Reason: ${due.frozenReason}` : 'Centre frozen',
                  due.amount > 0 ? `Pending ₹${due.amount.toLocaleString('en-IN')}` : null,
                  'Upload and report viewing are disabled until payment is approved or Super Admin activates the centre.',
                ]
                  .filter(Boolean)
                  .join('\n');
                toast.info(detail);
              }}
            >
              Centre frozen{due.frozenReason ? `: ${due.frozenReason}` : ''}
              {due.amount > 0 ? ` · ₹${due.amount.toLocaleString('en-IN')} due` : ''}
            </button>
            {due.amount > 0 && (
              due.pendingPaymentRequest ? (
                <span className="shrink-0 text-[11px] font-semibold text-rose-800 whitespace-nowrap">
                  Payment awaiting approval
                </span>
              ) : (
                <button
                  type="button"
                  data-testid="centre-frozen-pay-now"
                  onClick={() => setPayOpen(true)}
                  className="h-7 px-2.5 rounded-lg bg-rose-700 text-white text-[11px] font-bold hover:bg-rose-800 shrink-0"
                >
                  Pay now
                </button>
              )
            )}
          </div>
        </div>
      )}

      {showDue && !showFrozen && (
        <div
          data-testid="postpaid-due-banner"
          className="w-full border-b border-amber-300 bg-amber-50 px-3 py-1.5 text-amber-950"
        >
          <div className="flex items-center gap-2 text-xs sm:text-sm font-semibold min-w-0">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
            <button
              type="button"
              className="min-w-0 flex-1 text-left truncate"
              title={msg}
              onClick={() => toast.info(msg)}
            >
              {msg}
            </button>
            {due.pendingPaymentRequest ? (
              <span className="shrink-0 text-[11px] font-semibold text-amber-800 whitespace-nowrap">
                Payment awaiting approval
              </span>
            ) : (
              <button
                type="button"
                data-testid="postpaid-pay-now"
                onClick={() => setPayOpen(true)}
                className="h-7 px-2.5 rounded-lg bg-amber-600 text-white text-[11px] font-bold hover:bg-amber-700 shrink-0"
              >
                Pay now
              </button>
            )}
          </div>
        </div>
      )}

      <PaymentQrModal
        open={payOpen}
        onClose={() => setPayOpen(false)}
        title="Pay monthly invoice"
        amount={due.amount}
        amountReadOnly
        upiId={due.upiId || ''}
        upiName={due.upiName || 'Radionline'}
        collectionLabel={due.collectionLabel}
        noteLabel={`Invoice ${months}`}
        busy={busy}
        onSubmit={pay}
        helpText="Pay the full pending amount, then press Payment done. Invoices are marked paid after Super Admin approval."
      />
    </>
  );
}
