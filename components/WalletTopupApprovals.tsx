'use client';

/**
 * Super Admin: pop-up for pending centre wallet top-ups AND postpaid invoice payments.
 * Polls every 30 s (and on focus). Approve credits wallet (TOPUP) or marks invoices paid
 * (INVOICE_PAYMENT); Reject leaves balances/invoices unchanged.
 */
import React, { Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { Wallet, CheckCircle2, XCircle, Receipt } from 'lucide-react';
import { ApiClient, apiErrorMessage, type WalletTopup } from '@/lib/api-client';
import { Modal } from '@/components/ui/Modal';
import { toast } from '@/components/ui/Toast';

function isInvoicePayment(t: WalletTopup) {
  const p = (t.purpose || t.type || 'TOPUP').toUpperCase();
  return p === 'INVOICE_PAYMENT';
}

export default function WalletTopupApprovals() {
  return (
    <Suspense fallback={null}>
      <WalletTopupApprovalsInner />
    </Suspense>
  );
}

function WalletTopupApprovalsInner() {
  const [items, setItems] = useState<WalletTopup[]>([]);
  const [open, setOpen] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const seen = useRef<Set<string>>(new Set());
  const searchParams = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();

  const load = useCallback(async () => {
    try {
      const rows = await ApiClient.getWalletTopups('PENDING');
      setItems(rows);
      if (rows.some((r) => !seen.current.has(r.id))) setOpen(true);
    } catch {
      /* endpoint missing / offline: stay quiet */
    }
  }, []);

  useEffect(() => {
    load();
    const t = setInterval(load, 30000);
    const onFocus = () => load();
    window.addEventListener('focus', onFocus);
    return () => {
      clearInterval(t);
      window.removeEventListener('focus', onFocus);
    };
  }, [load]);

  // Bell PAYMENT_REQUESTED deep-link: /dashboard?verifyPayments=1 opens this popup.
  useEffect(() => {
    if (searchParams.get('verifyPayments') !== '1') return;
    setOpen(true);
    load();
    const next = new URLSearchParams(searchParams.toString());
    next.delete('verifyPayments');
    const qs = next.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  }, [searchParams, load, router, pathname]);

  const close = () => {
    items.forEach((i) => seen.current.add(i.id));
    setOpen(false);
  };

  const decide = async (t: WalletTopup, approve: boolean) => {
    let note: string | undefined;
    if (!approve) {
      const n = window.prompt('Reason for rejecting (shown to the centre):', 'Payment not received');
      if (n === null) return;
      note = n;
    }
    setBusyId(t.id);
    try {
      const invoice = isInvoicePayment(t);
      if (approve) {
        const r = await ApiClient.approveWalletTopup(t.id);
        if (invoice) {
          toast.success(`₹${t.amount} invoice payment approved for ${t.centerName || 'the centre'}`);
        } else {
          toast.success(`₹${t.amount} added to ${t.centerName || 'the centre'}'s wallet${r.balance != null ? ` (balance ₹${r.balance})` : ''}`);
        }
      } else {
        await ApiClient.rejectWalletTopup(t.id, note);
        toast.success(invoice ? 'Invoice payment rejected' : 'Top-up rejected');
      }
      const rest = items.filter((i) => i.id !== t.id);
      setItems(rest);
      if (!rest.length) setOpen(false);
    } catch (e) {
      toast.error(apiErrorMessage(e, 'Could not update the payment request'));
    } finally {
      setBusyId(null);
    }
  };

  if (!items.length && !open) return null;

  const invoiceCount = items.filter(isInvoicePayment).length;
  const topupCount = items.length - invoiceCount;
  const pillLabel = [
    topupCount ? `${topupCount} wallet top-up${topupCount > 1 ? 's' : ''}` : '',
    invoiceCount ? `${invoiceCount} invoice payment${invoiceCount > 1 ? 's' : ''}` : '',
  ].filter(Boolean).join(' · ');

  return (
    <>
      {!open && (
        <button
          type="button"
          onClick={() => setOpen(true)}
          data-testid="wallet-approvals-pill"
          className="fixed bottom-4 right-4 z-[60] inline-flex items-center gap-2 rounded-full bg-amber-500 px-4 py-2 text-sm font-semibold text-white shadow-lg hover:bg-amber-600"
        >
          <Wallet className="w-4 h-4" /> {pillLabel} to verify
        </button>
      )}
      <Modal open={open} onClose={close} title="Payments to verify" size="md">
        <p className="mb-3 text-xs text-slate-500">
          Check that each payment reached the UPI account before approving. Wallet top-ups credit the prepaid balance; invoice payments mark past-month invoices paid (and may unfreeze auto-frozen centres).
        </p>
        <ul className="divide-y divide-slate-100" data-testid="wallet-approvals">
          {items.map((t) => {
            const invoice = isInvoicePayment(t);
            return (
              <li key={t.id} className="flex flex-wrap items-center gap-x-3 gap-y-1.5 py-2.5">
                <div className="min-w-0 basis-full sm:basis-0 sm:flex-1">
                  <div className="text-sm font-semibold text-slate-900 flex items-center gap-1.5">
                    {invoice ? <Receipt className="w-3.5 h-3.5 text-violet-600" /> : <Wallet className="w-3.5 h-3.5 text-sky-600" />}
                    {t.centerName || t.centerId}
                  </div>
                  <div className="text-[11px] text-slate-500">
                    {invoice ? 'Invoice payment' : 'Wallet top-up'} · {t.requestedBy || 'Centre'} · {new Date(t.requestedAt).toLocaleString('en-IN')}
                    {t.reference ? <> · UTR <span className="font-mono">{t.reference}</span></> : null}
                  </div>
                </div>
                <div className="text-base font-bold font-mono text-slate-900">₹{t.amount.toLocaleString('en-IN')}</div>
                <div className="flex gap-1.5 ml-auto sm:ml-0">
                  <button type="button" disabled={busyId === t.id} onClick={() => decide(t, true)} className="h-9 sm:h-8 px-3 rounded-lg bg-emerald-600 text-white text-xs font-bold inline-flex items-center gap-1 hover:bg-emerald-700 disabled:opacity-60">
                    <CheckCircle2 className="w-3.5 h-3.5" /> Approve
                  </button>
                  <button type="button" disabled={busyId === t.id} onClick={() => decide(t, false)} className="h-9 sm:h-8 px-3 rounded-lg border border-rose-200 bg-white text-rose-700 text-xs font-bold inline-flex items-center gap-1 hover:bg-rose-50 disabled:opacity-60">
                    <XCircle className="w-3.5 h-3.5" /> Reject
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      </Modal>
    </>
  );
}
