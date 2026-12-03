'use client';

/**
 * t83: centre prepaid wallet. Shows the balance (highlighted when it can't cover one report),
 * "Add money" -> UPI QR for the platform UPI ID -> "Payment done" (pending Super Admin approval).
 * Renders nothing for postpaid centres. variant="banner" is a slim warning for other pages.
 */
import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { QRCodeSVG } from 'qrcode.react';
import { Wallet, Plus, AlertTriangle, Clock, CheckCircle2, XCircle, RefreshCw } from 'lucide-react';
import { ApiClient, apiErrorMessage, type CenterWallet, type WalletTransaction } from '@/lib/api-client';
import { Modal } from '@/components/ui/Modal';
import { toast } from '@/components/ui/Toast';

const AMOUNTS = [1000, 2000, 5000];

export function upiLink(upiId: string, name: string, amount: number, note: string) {
  const q = new URLSearchParams({ pa: upiId, pn: name, am: String(amount), cu: 'INR', tn: note.slice(0, 50) });
  return `upi://pay?${q.toString()}`;
}

/** Shared UPI QR + Payment done modal (prepaid top-up and postpaid invoice payment). */
export function PaymentQrModal({
  open,
  onClose,
  title,
  amount,
  amountReadOnly = false,
  amountChoices = AMOUNTS,
  onAmountChange,
  upiId,
  upiName,
  collectionLabel,
  noteLabel,
  busy,
  onSubmit,
  helpText,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  amount: number;
  amountReadOnly?: boolean;
  amountChoices?: number[];
  onAmountChange?: (n: number) => void;
  upiId: string;
  upiName: string;
  collectionLabel?: string | null;
  noteLabel: string;
  busy?: boolean;
  onSubmit: (reference: string) => void | Promise<void>;
  helpText?: string;
}) {
  const [reference, setReference] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const submit = async () => {
    setSubmitting(true);
    try {
      await onSubmit(reference.trim());
      setReference('');
    } finally {
      setSubmitting(false);
    }
  };
  const pending = busy || submitting;
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={title}
      size="sm"
      footer={
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="h-9 px-4 rounded-lg border border-slate-300 bg-white text-sm">Cancel</button>
          <button type="button" data-testid="wallet-payment-done" onClick={submit} disabled={pending} className="h-9 px-4 rounded-lg bg-emerald-600 text-white text-sm font-semibold hover:bg-emerald-700 disabled:opacity-60">
            {pending ? 'Sending…' : 'Payment done'}
          </button>
        </div>
      }
    >
      <div className="space-y-3">
        <div>
          <label className="block text-xs font-semibold text-slate-600 mb-1">Amount</label>
          {amountReadOnly ? (
            <div data-testid="wallet-amount-readonly" className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-slate-50 text-sm font-mono font-bold flex items-center">
              ₹{amount.toLocaleString('en-IN')}
            </div>
          ) : (
            <select data-testid="wallet-amount" value={amount} onChange={(e) => onAmountChange?.(Number(e.target.value))} className="w-full h-9 px-3 rounded-lg border border-slate-300 bg-white text-sm">
              {amountChoices.map((a) => (
                <option key={a} value={a}>₹{a.toLocaleString('en-IN')}</option>
              ))}
            </select>
          )}
        </div>
        <div className="flex flex-col items-center gap-2 rounded-xl border border-slate-200 bg-white p-3" data-testid="wallet-qr">
          <QRCodeSVG value={upiLink(upiId, upiName, amount, noteLabel)} size={176} level="M" />
          <div className="text-center">
            <div className="text-lg font-bold font-mono text-slate-900">₹{amount.toLocaleString('en-IN')}</div>
            <div className="text-xs text-slate-500">Scan with any UPI app or pay to</div>
            {collectionLabel && (
              <div className="text-[11px] font-semibold text-slate-600 mt-0.5">{collectionLabel}</div>
            )}
            <div className="text-sm font-mono font-semibold text-slate-800">{upiId}</div>
          </div>
        </div>
        <div>
          <label className="block text-xs font-semibold text-slate-600 mb-1">UPI reference / UTR <span className="font-normal text-slate-400">(optional)</span></label>
          <input value={reference} onChange={(e) => setReference(e.target.value)} maxLength={60} placeholder="e.g. 4123 5678 9012" className="w-full h-9 px-3 rounded-lg border border-slate-300 bg-white text-sm font-mono" />
        </div>
        <p className="text-[11px] text-slate-500">
          {helpText || 'After paying, press Payment done. The Super Admin will verify the payment.'}
        </p>
      </div>
    </Modal>
  );
}

function txnKindLabel(kind: string) {
  const k = (kind || '').toUpperCase();
  if (k === 'CHARGE') return 'Charge';
  if (k === 'REFUND') return 'Refund';
  if (k === 'TOPUP') return 'Top-up';
  if (k === 'ADJUST') return 'Adjust';
  return kind || '—';
}

function txnCaseLabel(t: WalletTransaction) {
  if (t.patientName || t.patientNumber) {
    return [t.patientNumber, t.patientName].filter(Boolean).join(' · ');
  }
  if (t.caseId) return t.caseId;
  return t.note || t.ref || '—';
}

function formatTxnDate(iso: string) {
  try {
    return new Date(iso).toLocaleString('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return iso;
  }
}

export function WalletTxnList({ transactions }: { transactions?: WalletTransaction[] | null }) {
  const rows = transactions || [];
  if (!rows.length) {
    return <p className="text-[11px] text-slate-400 italic mt-3">No wallet transactions yet.</p>;
  }
  return (
    <div className="mt-3" data-testid="wallet-txn-list">
      {/* Phone: 2-line rows */}
      <ul className="sm:hidden divide-y divide-slate-100">
        {rows.map((t) => (
          <li key={t.id} data-testid="wallet-txn-row" className="py-2">
            <div className="flex items-baseline justify-between gap-2 text-[11px]">
              <span className="text-slate-500 truncate">
                {formatTxnDate(t.createdAt)}
                <span className="text-slate-300 mx-1">·</span>
                <span className="font-semibold text-slate-700">{txnKindLabel(t.kind)}</span>
              </span>
              <span className={`font-mono font-bold shrink-0 ${t.amount < 0 ? 'text-rose-700' : 'text-emerald-700'}`}>
                {t.amount < 0 ? '−' : '+'}₹{Math.abs(t.amount).toLocaleString('en-IN')}
              </span>
            </div>
            <div className="flex items-baseline justify-between gap-2 text-[11px] mt-0.5">
              <span className="text-slate-600 truncate" title={txnCaseLabel(t)}>{txnCaseLabel(t)}</span>
              <span className="font-mono text-slate-700 shrink-0">₹{Number(t.balanceAfter || 0).toLocaleString('en-IN')}</span>
            </div>
          </li>
        ))}
      </ul>
      {/* sm+: table without forced min-width */}
      <div className="hidden sm:block overflow-x-auto">
        <table className="w-full text-[11px]">
          <thead>
            <tr className="text-left text-[10px] uppercase tracking-wide text-slate-400">
              <th className="py-1 pr-2 font-semibold">Date</th>
              <th className="py-1 pr-2 font-semibold">Kind</th>
              <th className="py-1 pr-2 font-semibold">Case / patient</th>
              <th className="py-1 pr-2 font-semibold text-right">Amount</th>
              <th className="py-1 font-semibold text-right">Balance</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {rows.map((t) => (
              <tr key={t.id} data-testid="wallet-txn-row">
                <td className="py-1.5 pr-2 text-slate-500 whitespace-nowrap">{formatTxnDate(t.createdAt)}</td>
                <td className="py-1.5 pr-2 font-semibold text-slate-700">{txnKindLabel(t.kind)}</td>
                <td className="py-1.5 pr-2 text-slate-600 max-w-[180px] truncate" title={txnCaseLabel(t)}>
                  {txnCaseLabel(t)}
                </td>
                <td className={`py-1.5 pr-2 text-right font-mono font-bold ${t.amount < 0 ? 'text-rose-700' : 'text-emerald-700'}`}>
                  {t.amount < 0 ? '−' : '+'}₹{Math.abs(t.amount).toLocaleString('en-IN')}
                </td>
                <td className="py-1.5 text-right font-mono text-slate-700">₹{Number(t.balanceAfter || 0).toLocaleString('en-IN')}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export default function WalletCard({
  centerId,
  canTopUp,
  variant = 'card',
}: {
  centerId: string | null | undefined;
  canTopUp?: boolean;
  variant?: 'card' | 'banner';
}) {
  const [w, setW] = useState<CenterWallet | null>(null);
  const [open, setOpen] = useState(false);
  const [amount, setAmount] = useState(1000);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    if (!centerId) return;
    try {
      setW(await ApiClient.getCenterWallet(centerId));
    } catch {
      setW(null);
    }
  }, [centerId]);

  useEffect(() => {
    load();
  }, [load]);

  if (!w || w.billingMode !== 'prepaid') return null;
  const pending = (w.topups || []).filter((t) => t.status === 'PENDING');

  if (variant === 'banner') {
    if (!w.lowBalance && !pending.length) return null;
    return (
      <div
        data-testid="wallet-banner"
        className={`flex flex-wrap items-center gap-2 rounded-lg border px-3 py-2 text-xs font-semibold ${
          w.insufficient ? 'border-rose-200 bg-rose-50 text-rose-800' : 'border-amber-200 bg-amber-50 text-amber-800'
        }`}
      >
        <AlertTriangle className="w-4 h-4 shrink-0" />
        <span>
          {w.insufficient
            ? `Wallet balance ₹${w.balance} can't cover a report (₹${w.reportCharge}). New uploads are paused until money is added.`
            : `Wallet balance is running low: ₹${w.balance} (about ${w.reportsLeft} report${w.reportsLeft === 1 ? '' : 's'} left).`}
          {pending.length ? ` ${pending.length} top-up awaiting approval.` : ''}
        </span>
        <Link href="/dashboard/center-invoices" className="ml-auto underline">
          Open wallet
        </Link>
      </div>
    );
  }

  const submit = async (reference: string) => {
    if (!centerId) return;
    setBusy(true);
    try {
      await ApiClient.requestWalletTopup(centerId, amount, reference || undefined);
      toast.success('Payment marked as done. The Super Admin will verify it and credit your wallet.');
      setOpen(false);
      load();
    } catch (e) {
      toast.error(apiErrorMessage(e, 'Could not send the payment request'));
      throw e;
    } finally {
      setBusy(false);
    }
  };

  const tone = w.insufficient
    ? 'border-rose-300 bg-rose-50'
    : w.lowBalance
      ? 'border-amber-300 bg-amber-50'
      : 'border-slate-200 bg-white';

  return (
    <div className={`rounded-xl border p-3 sm:p-4 ${tone}`} data-testid="wallet-card">
      <div className="flex flex-wrap items-center gap-3">
        <div className="h-10 w-10 rounded-xl bg-sky-100 text-sky-700 flex items-center justify-center">
          <Wallet className="w-5 h-5" />
        </div>
        <div className="min-w-0">
          <div className="text-[10px] font-bold uppercase tracking-wide text-slate-500">
            Prepaid wallet · {w.centerName}
          </div>
          <div className="text-xl font-bold font-mono text-slate-900" data-testid="wallet-balance">₹{w.balance.toLocaleString('en-IN')}</div>
          <div className="text-[11px] text-slate-500">₹{w.reportCharge} per report · about {w.reportsLeft} report{w.reportsLeft === 1 ? '' : 's'} left</div>
        </div>
        <div className="ml-auto flex gap-2">
          <button type="button" onClick={load} title="Refresh" className="h-9 w-9 rounded-lg border border-slate-200 bg-white text-slate-600 flex items-center justify-center hover:bg-slate-50">
            <RefreshCw className="w-4 h-4" />
          </button>
          {canTopUp && (
            <button type="button" data-testid="wallet-add-money" onClick={() => setOpen(true)} className="h-9 px-3 rounded-lg bg-sky-600 text-white text-sm font-semibold hover:bg-sky-700 inline-flex items-center gap-1.5">
              <Plus className="w-4 h-4" /> Add money
            </button>
          )}
        </div>
      </div>

      {(w.insufficient || w.lowBalance) && (
        <div className={`mt-3 flex items-center gap-2 rounded-lg px-3 py-2 text-xs font-semibold ${w.insufficient ? 'bg-rose-100 text-rose-800' : 'bg-amber-100 text-amber-800'}`} data-testid="wallet-warning">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          {w.insufficient
            ? `Balance is less than one report charge (₹${w.reportCharge}). Add money to keep uploading.`
            : 'Balance is about to run out. Add money soon.'}
        </div>
      )}

      {(w.topups || []).length > 0 && (
        <ul className="mt-3 space-y-1">
          {(w.topups || []).slice(0, 4).map((t) => (
            <li key={t.id} className="flex items-center gap-2 text-[11px] text-slate-600">
              {t.status === 'PENDING' ? <Clock className="w-3.5 h-3.5 text-amber-600" /> : t.status === 'APPROVED' ? <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" /> : <XCircle className="w-3.5 h-3.5 text-rose-600" />}
              <span className="font-mono font-semibold">₹{t.amount}</span>
              <span>{t.status === 'PENDING' ? 'Awaiting Super Admin approval' : t.status === 'APPROVED' ? 'Credited' : `Rejected${t.note ? `: ${t.note}` : ''}`}</span>
              <span className="ml-auto text-slate-400">{new Date(t.requestedAt).toLocaleDateString('en-IN')}</span>
            </li>
          ))}
        </ul>
      )}

      <div className="mt-3 pt-2 border-t border-slate-100">
        <div className="text-[10px] font-bold uppercase tracking-wide text-slate-500">Transactions</div>
        <WalletTxnList transactions={w.transactions} />
      </div>

      <PaymentQrModal
        open={open}
        onClose={() => setOpen(false)}
        title="Add money to wallet"
        amount={amount}
        onAmountChange={setAmount}
        upiId={w.upiId}
        upiName={w.upiName}
        collectionLabel={w.collectionLabel}
        noteLabel={`Wallet ${w.centerName}`}
        busy={busy}
        onSubmit={submit}
        helpText="After paying, press Payment done. The amount is added once the Super Admin confirms the payment."
      />
    </div>
  );
}
