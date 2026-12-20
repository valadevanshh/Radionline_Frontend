'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { Handshake, Plus, RefreshCw, Search, Trash2 } from 'lucide-react';
import { ApiClient, ReferralPerson, apiErrorMessage } from '@/lib/api-client';
import { RadiologyStore } from '@/lib/radiology-store';
import { toast, useConfirm } from '@/components/ui';

const fieldCls = 'h-9 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900';

export default function ReferralPersonsPage() {
  const confirm = useConfirm();
  const [allowed, setAllowed] = useState(false);
  const [rows, setRows] = useState<ReferralPerson[]>([]);
  const [q, setQ] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [editId, setEditId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [notes, setNotes] = useState('');

  const load = async () => {
    setLoading(true);
    try {
      setRows(await ApiClient.getReferralPersons());
    } catch (err) {
      toast.error(apiErrorMessage(err, 'Could not load referral persons'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const role = RadiologyStore.getSession()?.role;
    setAllowed(role === 'SUPER_ADMIN');
    if (role === 'SUPER_ADMIN') load();
  }, []);

  const resetForm = () => {
    setEditId(null);
    setName('');
    setPhone('');
    setEmail('');
    setNotes('');
  };

  const startEdit = (row: ReferralPerson) => {
    setEditId(row.id);
    setName(row.name.replace(/^DR\.\s*/i, ''));
    setPhone(row.phone || '');
    setEmail(row.email || '');
    setNotes(row.notes || '');
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      toast.error('Referral person name is required');
      return;
    }
    setSaving(true);
    try {
      const body = { name: name.trim(), phone: phone.trim(), email: email.trim(), notes: notes.trim() };
      if (editId) await ApiClient.updateReferralPerson(editId, body);
      else await ApiClient.createReferralPerson(body);
      toast.success(editId ? 'Referral person updated' : 'Referral person added');
      resetForm();
      await load();
    } catch (err) {
      toast.error(apiErrorMessage(err, 'Could not save referral person'));
    } finally {
      setSaving(false);
    }
  };

  const remove = async (row: ReferralPerson) => {
    const ok = await confirm({
      title: 'Remove referral person',
      message: `${row.name} will be removed from centres. Past monthly invoices stay as they are.`,
      confirmLabel: 'Remove',
      variant: 'danger',
    });
    if (!ok) return;
    try {
      await ApiClient.deleteReferralPerson(row.id);
      toast.success('Referral person removed');
      if (editId === row.id) resetForm();
      await load();
    } catch (err) {
      toast.error(apiErrorMessage(err, 'Could not remove referral person'));
    }
  };

  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase();
    if (!needle) return rows;
    return rows.filter((r) => [r.name, r.phone, r.email, r.notes].some((v) => (v || '').toLowerCase().includes(needle)));
  }, [rows, q]);

  if (!allowed) {
    return <div className="p-6 text-sm text-slate-500">Referral persons are available to the Super Admin.</div>;
  }

  return (
    <div className="p-4 md:p-6 max-w-6xl mx-auto space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="h-10 w-10 rounded-xl bg-sky-50 text-sky-700 flex items-center justify-center">
            <Handshake size={20} />
          </div>
          <div>
            <h1 className="text-lg font-bold text-slate-900">Referral Persons</h1>
            <p className="text-xs text-slate-500">Add a person, then assign them to a centre with the amount we pay for each report.</p>
          </div>
        </div>
        <button type="button" onClick={load} className="h-9 px-3 rounded-lg border border-slate-300 bg-white text-sm text-slate-700 inline-flex items-center gap-1.5">
          <RefreshCw size={14} /> Refresh
        </button>
      </div>

      <form onSubmit={save} className="rounded-xl border border-slate-200 bg-white p-4 grid grid-cols-1 md:grid-cols-2 gap-3">
        <div>
          <label className="block text-xs font-semibold text-slate-700 mb-1">Name *</label>
          <input className={fieldCls} value={name} onChange={(e) => setName(e.target.value)} placeholder="Referral person name" />
        </div>
        <div>
          <label className="block text-xs font-semibold text-slate-700 mb-1">Phone</label>
          <input className={fieldCls} value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="Phone" />
        </div>
        <div>
          <label className="block text-xs font-semibold text-slate-700 mb-1">Email</label>
          <input className={fieldCls} value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Email" />
        </div>
        <div>
          <label className="block text-xs font-semibold text-slate-700 mb-1">Notes</label>
          <input className={fieldCls} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Optional notes" />
        </div>
        <div className="md:col-span-2 flex items-center gap-2">
          <button type="submit" disabled={saving} className="h-9 px-3 rounded-lg bg-sky-600 text-white text-sm font-semibold inline-flex items-center gap-1.5 disabled:opacity-50">
            <Plus size={15} /> {editId ? 'Save changes' : 'Add referral person'}
          </button>
          {editId && (
            <button type="button" onClick={resetForm} className="h-9 px-3 rounded-lg border border-slate-300 text-sm">Cancel</button>
          )}
        </div>
      </form>

      <div className="relative">
        <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
        <input className={`${fieldCls} pl-8`} placeholder="Search referral persons" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>

      <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        {loading ? (
          <p className="p-4 text-sm text-slate-500">Loading…</p>
        ) : filtered.length === 0 ? (
          <p className="p-4 text-sm text-slate-500">No referral persons yet.</p>
        ) : (
          <ul className="divide-y divide-slate-100">
            {filtered.map((row) => (
              <li key={row.id} className="p-3 flex flex-wrap items-center gap-3">
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-semibold text-slate-900">{row.name}</div>
                  <div className="text-xs text-slate-500">{[row.phone, row.email, row.notes].filter(Boolean).join(' · ') || 'No contact details'}</div>
                </div>
                <button type="button" onClick={() => startEdit(row)} className="h-8 px-3 rounded-lg border border-slate-300 text-xs font-semibold">Edit</button>
                <button type="button" onClick={() => remove(row)} className="h-8 px-3 rounded-lg border border-rose-200 text-rose-700 text-xs font-semibold inline-flex items-center gap-1">
                  <Trash2 size={13} /> Remove
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
