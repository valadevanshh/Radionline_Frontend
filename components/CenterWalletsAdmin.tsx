'use client';

/** t83 (Super Admin): billing mode (postpaid / prepaid), wallet balance, adjust, txn list. */
import React, { useCallback, useEffect, useState } from 'react';
import { Wallet } from 'lucide-react';
import { ApiClient, apiErrorMessage, type CenterWallet } from '@/lib/api-client';
import { toast } from '@/components/ui/Toast';
import { WalletTxnList } from '@/components/WalletCard';
import { Modal } from '@/components/ui/Modal';

export default function CenterWalletsAdmin() {
  const [rows, setRows] = useState<CenterWallet[]>([]);
  const [open, setOpen] = useState(false);
  const [detail, setDetail] = useState<CenterWallet | null>(null);
  const [adjustCenter, setAdjustCenter] = useState<CenterWallet | null>(null);
  const [adjustAmount, setAdjustAmount] = useState('');
  const [adjustNote, setAdjustNote] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      setRows(await ApiClient.getCenterWallets());
    } catch {
      setRows([]);
    }
  }, []);

  useEffect(() => {
    if (open) load();
  }, [open, load]);

  const setMode = async (c: CenterWallet, mode: 'prepaid' | 'postpaid') => {
    try {
      const r = await ApiClient.setCenterBillingMode(c.centerId, mode);
      setRows((prev) => prev.map((x) => (x.centerId === c.centerId ? { ...x, ...r } : x)));
      if (r.notice) toast.success(r.notice);
      else toast.success(`${c.centerName} is now ${mode}`);
      if (mode === 'postpaid' && (r.residualBalance || 0) > 0) {
        toast.success(`Wallet still holds ₹${r.residualBalance} — settle or adjust if needed.`);
      }
    } catch (e) {
      toast.error(apiErrorMessage(e, 'Could not change billing mode'));
    }
  };

  const openDetail = async (c: CenterWallet) => {
    try {
      const full = await ApiClient.getCenterWallet(c.centerId);
      setDetail(full);
    } catch (e) {
      toast.error(apiErrorMessage(e, 'Could not load wallet'));
    }
  };

  const submitAdjust = async () => {
    if (!adjustCenter) return;
    const amount = Number(adjustAmount);
    if (!Number.isFinite(amount) || amount === 0) {
      toast.error('Enter a non-zero amount');
      return;
    }
    if (!adjustNote.trim()) {
      toast.error('A note is required');
      return;
    }
    setBusy(true);
    try {
      const r = await ApiClient.adjustCenterWallet(adjustCenter.centerId, amount, adjustNote.trim());
      setRows((prev) => prev.map((x) => (x.centerId === adjustCenter.centerId ? { ...x, ...r } : x)));
      if (detail?.centerId === adjustCenter.centerId) setDetail({ ...detail, ...r });
      toast.success(`Adjusted ₹${amount > 0 ? '+' : ''}${amount}`);
      setAdjustCenter(null);
      setAdjustNote('');
      setAdjustAmount('');
    } catch (e) {
      toast.error(apiErrorMessage(e, 'Could not adjust wallet'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="rounded-xl border border-slate-200 bg-white" data-testid="center-wallets-admin">
      <button type="button" onClick={() => setOpen((v) => !v)} className="w-full flex items-center gap-2 px-3 py-2.5 text-left">
        <Wallet className="w-4 h-4 text-sky-600" />
        <span className="text-sm font-bold text-slate-800">Centre billing mode & wallets</span>
        <span className="ml-auto text-xs text-slate-500">{open ? 'Hide' : 'Show'}</span>
      </button>
      {open && (
        <div className="overflow-x-auto border-t border-slate-100">
          <table className="w-full text-xs">
            <thead className="bg-slate-50 text-[10px] uppercase text-slate-500">
              <tr>
                <th className="px-3 py-2 text-left">Centre</th>
                <th className="px-3 py-2 text-left">Billing</th>
                <th className="px-3 py-2 text-right">Wallet</th>
                <th className="px-3 py-2 text-right">Per report</th>
                <th className="hidden sm:table-cell px-3 py-2 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map((c) => (
                <tr key={c.centerId}>
                  <td className="px-3 py-2 font-semibold text-slate-800">
                    <div>{c.centerName}</div>
                    <div className="sm:hidden mt-1 flex gap-3 text-[11px] font-medium">
                      <button type="button" className="underline text-sky-700" onClick={() => openDetail(c)}>
                        Txns
                      </button>
                      <button
                        type="button"
                        data-testid="wallet-adjust-open"
                        className="underline text-slate-700"
                        onClick={() => { setAdjustAmount(''); setAdjustNote(''); setAdjustCenter(c); }}
                      >
                        Adjust
                      </button>
                    </div>
                  </td>
                  <td className="px-3 py-2">
                    <select value={c.billingMode} onChange={(e) => setMode(c, e.target.value as 'prepaid' | 'postpaid')} className="h-8 rounded-lg border border-slate-300 bg-white px-2 text-xs">
                      <option value="postpaid">Postpaid (monthly)</option>
                      <option value="prepaid">Prepaid (wallet)</option>
                    </select>
                  </td>
                  <td className={`px-3 py-2 text-right font-mono font-bold ${c.billingMode === 'prepaid' && c.insufficient ? 'text-rose-700' : c.billingMode === 'prepaid' && c.lowBalance ? 'text-amber-700' : 'text-slate-800'}`}>
                    {c.billingMode === 'prepaid'
                      ? `₹${c.balance.toLocaleString('en-IN')}`
                      : (c.residualBalance || c.balance)
                        ? `₹${(c.residualBalance || c.balance).toLocaleString('en-IN')} left`
                        : '—'}
                  </td>
                  <td className="px-3 py-2 text-right font-mono text-slate-600">₹{c.reportCharge}</td>
                  <td className="hidden sm:table-cell px-3 py-2 text-right space-x-2 whitespace-nowrap">
                    <button type="button" className="underline text-sky-700" onClick={() => openDetail(c)}>
                      Txns
                    </button>
                    <button
                      type="button"
                      data-testid="wallet-adjust-open"
                      className="underline text-slate-700"
                      onClick={() => { setAdjustAmount(''); setAdjustNote(''); setAdjustCenter(c); }}
                    >
                      Adjust
                    </button>
                  </td>
                </tr>
              ))}
              {!rows.length && (
                <tr><td colSpan={5} className="px-3 py-4 text-center text-slate-400">No centres</td></tr>
              )}
            </tbody>
          </table>
        </div>
      )}

      <Modal open={!!detail} onClose={() => setDetail(null)} title={detail ? `${detail.centerName} · wallet` : 'Wallet'} size="md">
        {detail && (
          <div className="space-y-2">
            <div className="flex flex-wrap gap-3 text-xs">
              <div>
                <span className="text-slate-500">Mode</span>{' '}
                <span className="font-semibold">{detail.billingMode}</span>
              </div>
              <div>
                <span className="text-slate-500">Balance</span>{' '}
                <span className="font-mono font-bold">₹{detail.balance.toLocaleString('en-IN')}</span>
              </div>
              {(detail.residualBalance || 0) > 0 && detail.billingMode === 'postpaid' && (
                <div className="text-amber-700 font-semibold">
                  Residual prepaid balance ₹{detail.residualBalance}
                </div>
              )}
            </div>
            <WalletTxnList transactions={detail.transactions} />
          </div>
        )}
      </Modal>

      <Modal
        open={!!adjustCenter}
        onClose={() => setAdjustCenter(null)}
        title={adjustCenter ? `Adjust wallet · ${adjustCenter.centerName}` : 'Adjust'}
        size="sm"
        footer={
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setAdjustCenter(null)} className="h-9 px-4 rounded-lg border border-slate-300 bg-white text-sm">
              Cancel
            </button>
            <button
              type="button"
              data-testid="wallet-adjust-submit"
              onClick={submitAdjust}
              disabled={busy}
              className="h-9 px-4 rounded-lg bg-slate-900 text-white text-sm font-semibold disabled:opacity-60"
            >
              {busy ? 'Saving…' : 'Apply adjust'}
            </button>
          </div>
        }
      >
        <div className="space-y-3">
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">Amount (+ credit / − debit)</label>
            <input
              data-testid="wallet-adjust-amount"
              type="number"
              value={adjustAmount}
              onChange={(e) => setAdjustAmount(e.target.value)}
              className="w-full h-9 px-3 rounded-lg border border-slate-300 bg-white text-sm font-mono"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">Note (required)</label>
            <input
              data-testid="wallet-adjust-note"
              value={adjustNote}
              onChange={(e) => setAdjustNote(e.target.value)}
              maxLength={500}
              placeholder="Reason for adjustment"
              className="w-full h-9 px-3 rounded-lg border border-slate-300 bg-white text-sm"
            />
          </div>
        </div>
      </Modal>
    </div>
  );
}
