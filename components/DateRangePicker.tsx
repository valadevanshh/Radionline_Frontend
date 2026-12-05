'use client';

import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { CalendarDays, ChevronLeft, ChevronRight } from 'lucide-react';
import {
  DEFAULT_RANGE,
  RANGE_PRESETS,
  formatDayMonthYear,
  formatRangeTrigger,
  monthWeeks,
  presetRange,
  rangeFromDates,
  type DashboardRange,
} from '@/lib/dashboard-range';

/*
 * Standalone range calendar matching the compact Radionline-style picker
 * (trigger + one-month grid, solid start/end, light in-between, Clear / Done).
 * Colours are inline: Tailwind gradient/shadow/ring utilities are unreliable
 * in this build (postcss-legacy-safari.mjs drops @property defaults).
 */
const BLUE = '#009ef7';
const BLUE_SOFT = '#d7f0fd';
const FOCUS = 'focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#009ef7]';
const SHADOW = { boxShadow: '0 8px 28px rgba(15,23,42,0.14), 0 2px 8px rgba(15,23,42,0.06)' };
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DOW = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];

function ymOf(iso: string): { y: number; m: number } {
  return { y: Number(iso.slice(0, 4)), m: Number(iso.slice(5, 7)) - 1 };
}
function shiftMonth(y: number, m: number, n: number) {
  const d = new Date(Date.UTC(y, m + n, 1));
  return { y: d.getUTCFullYear(), m: d.getUTCMonth() };
}

export default function DateRangePicker({ range, onChange }: { range: DashboardRange; onChange: (r: DashboardRange) => void }) {
  const [open, setOpen] = useState(false);
  const [mounted, setMounted] = useState(false);
  const [draftFrom, setDraftFrom] = useState(range.from);
  const [draftTo, setDraftTo] = useState(range.to);
  const [active, setActive] = useState<'from' | 'to'>('to');
  const [retargeted, setRetargeted] = useState(false);
  const [view, setView] = useState<'days' | 'months' | 'years'>('days');
  const [{ y, m }, setYm] = useState(() => ymOf(range.to || range.from));
  const [coords, setCoords] = useState({ top: 0, left: 0, width: 456, maxH: 480 });
  const btnRef = useRef<HTMLButtonElement>(null);
  const popRef = useRef<HTMLDivElement>(null);

  useEffect(() => setMounted(true), []);

  const syncFromRange = () => {
    setDraftFrom(range.from);
    setDraftTo(range.to);
    setActive('to');
    setRetargeted(false);
    setView('days');
    setYm(ymOf(range.to || range.from));
  };

  const place = () => {
    const el = btnRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const mobile = window.innerWidth < 768;
    const width = Math.min(mobile ? window.innerWidth - 16 : 456, window.innerWidth - 16);
    const maxH = Math.min(mobile ? 560 : 420, window.innerHeight - 16);
    let left = mobile ? 8 : rect.left;
    if (left + width > window.innerWidth - 8) left = window.innerWidth - width - 8;
    if (left < 8) left = 8;
    let top = rect.bottom + 4;
    if (top + Math.min(380, maxH) > window.innerHeight - 8) {
      const up = rect.top - 4 - Math.min(380, maxH);
      top = up >= 8 ? up : Math.max(8, window.innerHeight - Math.min(380, maxH) - 8);
    }
    setCoords({ top, left, width, maxH });
  };

  const openPicker = () => {
    syncFromRange();
    place();
    setOpen(true);
  };

  useEffect(() => {
    if (!open) return;
    const onWin = () => place();
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (btnRef.current?.contains(t) || popRef.current?.contains(t)) return;
      setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    window.addEventListener('resize', onWin);
    window.addEventListener('scroll', onWin, true);
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('resize', onWin);
      window.removeEventListener('scroll', onWin, true);
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const apply = (r: DashboardRange) => {
    onChange(r);
    setOpen(false);
  };
  const applyDates = (from: string, to: string) => apply(rangeFromDates(from, to));
  const done = () => {
    const a = draftFrom || draftTo;
    if (!a) return;
    applyDates(a, draftTo || a);
  };
  const clear = () => apply(presetRange(DEFAULT_RANGE));

  const pickDay = (iso: string) => {
    const bothSet = Boolean(draftFrom && draftTo);
    if (!retargeted && bothSet) {
      setDraftFrom(iso);
      setDraftTo('');
      setActive('to');
      return;
    }
    if (active === 'from' || !draftFrom) {
      setDraftFrom(iso);
      if (draftTo && iso > draftTo) setDraftTo('');
      setActive('to');
      setRetargeted(false);
      return;
    }
    if (iso < draftFrom) {
      setDraftTo(draftFrom);
      setDraftFrom(iso);
    } else {
      setDraftTo(iso);
    }
    setRetargeted(false);
  };

  const weeks = monthWeeks(y, m);
  const from = draftFrom;
  const to = draftTo;
  const inRange = (iso: string) => Boolean(from && to && iso > from && iso < to);
  const isStart = (iso: string) => iso === from;

  const fieldCls = (which: 'from' | 'to') =>
    `flex-1 min-w-0 flex items-center gap-1.5 px-1 pb-1.5 text-[13px] font-semibold bg-transparent border-0 border-b-2 rounded-none cursor-pointer ${FOCUS} ` +
    (active === which ? 'text-slate-900' : 'text-slate-600');

  const popover = open && mounted && createPortal(
    <div
      ref={popRef}
      role="dialog"
      aria-label="Date range"
      data-testid="date-range-popover"
      className="fixed rounded-xl bg-white border border-slate-200 overflow-hidden"
      style={{ top: coords.top, left: coords.left, width: coords.width, maxHeight: coords.maxH, zIndex: 80, display: 'grid', gridTemplateColumns: coords.width >= 420 ? '152px 1fr' : '1fr', ...SHADOW }}
    >
      {/* Presets: left column on desktop, wrap row on mobile */}
      <div className="shrink-0 border-b md:border-b-0 md:border-r border-slate-100 p-2 grid grid-cols-3 md:grid-cols-1 gap-1" style={{ alignSelf: 'start', alignContent: 'start', width: coords.width >= 420 ? 152 : '100%' }} data-testid="date-range-presets">
        {RANGE_PRESETS.map((p) => {
          const draftKey = rangeFromDates(draftFrom || range.from, draftTo || draftFrom || range.to).key;
          const on = draftFrom && (draftTo || draftFrom) ? draftKey === p.key : range.key === p.key;
          return (
            <button
              key={p.key}
              type="button"
              data-testid={`date-range-preset-${p.key}`}
              onClick={() => apply(presetRange(p.key))}
              className={`text-left text-[11px] md:text-xs font-semibold rounded-md px-2 py-1 md:py-1.5 whitespace-nowrap ${FOCUS} ${on ? 'text-white' : 'text-slate-600 hover:bg-slate-50'}`}
              style={on ? { background: BLUE } : undefined}
            >
              {p.label}
            </button>
          );
        })}
      </div>

      <div className="flex-1 min-w-0 p-3 flex flex-col">
        <div className="flex items-center gap-3 mb-3">
          <button type="button" data-testid="date-range-from" aria-label="Start date" onClick={() => { setActive('from'); setRetargeted(true); }} className={fieldCls('from')} style={{ borderBottomColor: active === 'from' ? BLUE : '#e2e8f0' }}>
            <CalendarDays className="w-3.5 h-3.5 shrink-0" style={{ color: active === 'from' ? BLUE : '#94a3b8' }} />
            <span className="truncate">{from ? formatDayMonthYear(from, '2') : 'Start'}</span>
          </button>
          <button type="button" data-testid="date-range-to" aria-label="End date" onClick={() => { setActive('to'); setRetargeted(true); }} className={fieldCls('to')} style={{ borderBottomColor: active === 'to' ? BLUE : '#e2e8f0' }}>
            <CalendarDays className="w-3.5 h-3.5 shrink-0" style={{ color: active === 'to' ? BLUE : '#94a3b8' }} />
            <span className="truncate">{to ? formatDayMonthYear(to, '2') : 'End'}</span>
          </button>
        </div>

        <div className="flex items-center justify-between mb-2">
          <button type="button" aria-label="Previous" onClick={() => {
            if (view === 'days') setYm(shiftMonth(y, m, -1));
            else if (view === 'months') setYm({ y: y - 1, m });
            else setYm({ y: y - 12, m });
          }} className={`p-1 rounded-md text-slate-500 hover:bg-slate-100 ${FOCUS}`}><ChevronLeft className="w-4 h-4" /></button>
          <button
            type="button"
            data-testid="date-range-month-title"
            className={`px-2 py-0.5 text-sm font-bold text-slate-800 rounded-md hover:bg-slate-100 ${FOCUS}`}
            onClick={() => setView((v) => (v === 'days' ? 'months' : v === 'months' ? 'years' : 'days'))}
          >
            {view === 'years' ? `${y - 5} \u2013 ${y + 6}` : view === 'months' ? String(y) : `${MONTHS[m]} ${y}`}
          </button>
          <button type="button" aria-label="Next" onClick={() => {
            if (view === 'days') setYm(shiftMonth(y, m, 1));
            else if (view === 'months') setYm({ y: y + 1, m });
            else setYm({ y: y + 12, m });
          }} className={`p-1 rounded-md text-slate-500 hover:bg-slate-100 ${FOCUS}`}><ChevronRight className="w-4 h-4" /></button>
        </div>

        {view === 'days' && (
          <div className="flex-1">
            <div className="grid grid-cols-7 mb-1">
              {DOW.map((d) => <div key={d} className="text-center text-[11px] text-slate-400 py-0.5">{d}</div>)}
            </div>
            <div className="grid grid-cols-7" data-testid="date-range-grid">
              {weeks.flat().map((iso, i) => {
                if (!iso) return <div key={`e${i}`} className="h-8" />;
                const start = isStart(iso);
                const end = Boolean(to) && iso === to;
                const mid = inRange(iso);
                const selected = start || end;
                const day = Number(iso.slice(8, 10));
                return (
                  <button
                    key={iso}
                    type="button"
                    data-testid={`date-range-day-${iso}`}
                    aria-label={formatDayMonthYear(iso)}
                    aria-pressed={selected || mid}
                    onClick={() => pickDay(iso)}
                    className={`h-8 text-[13px] font-medium ${FOCUS} ${selected ? 'text-white' : mid ? 'text-slate-800' : 'text-slate-700 hover:bg-slate-100'}`}
                    style={{
                      background: selected ? BLUE : mid ? BLUE_SOFT : 'transparent',
                      borderRadius: selected ? 6 : 0,
                    }}
                  >
                    {day}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {view === 'months' && (
          <div className="grid grid-cols-3 gap-1 flex-1 content-center">
            {MONTHS_SHORT.map((label, i) => (
              <button key={label} type="button" onClick={() => { setYm({ y, m: i }); setView('days'); }} className={`h-10 rounded-md text-sm font-semibold ${FOCUS} ${i === m ? 'text-white' : 'text-slate-700 hover:bg-slate-100'}`} style={i === m ? { background: BLUE } : undefined}>
                {label}
              </button>
            ))}
          </div>
        )}

        {view === 'years' && (
          <div className="grid grid-cols-4 gap-1 flex-1 content-center">
            {Array.from({ length: 12 }, (_, i) => y - 5 + i).map((yy) => (
              <button key={yy} type="button" onClick={() => { setYm({ y: yy, m }); setView('months'); }} className={`h-10 rounded-md text-sm font-semibold ${FOCUS} ${yy === y ? 'text-white' : 'text-slate-700 hover:bg-slate-100'}`} style={yy === y ? { background: BLUE } : undefined}>
                {yy}
              </button>
            ))}
          </div>
        )}

        <div className="flex items-center justify-between mt-3 pt-1">
          <button type="button" data-testid="date-range-clear" onClick={clear} className={`text-sm text-slate-500 hover:text-slate-800 px-1 py-1 rounded ${FOCUS}`}>Clear</button>
          <button type="button" data-testid="date-range-done" onClick={done} className={`h-8 px-3 rounded-md text-sm font-semibold border bg-white hover:bg-sky-50 ${FOCUS}`} style={{ color: BLUE, borderColor: BLUE }}>Done</button>
        </div>
      </div>
    </div>,
    document.body,
  );

  return (
    <div className="relative inline-flex" data-testid="dashboard-range">
      <button
        ref={btnRef}
        type="button"
        data-testid="dashboard-range-trigger"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => (open ? setOpen(false) : openPicker())}
        className={`h-8 inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white pl-2 pr-2.5 text-xs font-semibold text-slate-800 hover:border-slate-400 ${FOCUS}`}
      >
        <CalendarDays className="w-3.5 h-3.5 shrink-0" style={{ color: BLUE }} />
        <span className="whitespace-nowrap tabular-nums">{formatRangeTrigger(range.from, range.to)}</span>
      </button>
      {popover}
    </div>
  );
}
