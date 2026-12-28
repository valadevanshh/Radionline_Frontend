'use client';

import React from 'react';
import Link from 'next/link';
import { FileText, Users, CheckCircle2, Clock, Activity, AlertTriangle, ArrowRight, Wallet } from 'lucide-react';
import type { DashboardData } from '@/lib/api-client';
import type { UserAccount } from '@/lib/radiology-store';
import { managerCan } from '@/lib/access';
import { allReportsHref, dmy, type DashboardRange } from '@/lib/dashboard-range';
import DateRangePicker from '@/components/DateRangePicker';

/*
 * Colours are inline styles on purpose: Tailwind gradient utilities (bg-gradient-to-*, from-*, to-*)
 * render nothing in Chromium in this build, because postcss-legacy-safari.mjs drops the @property
 * rules that give --tw-gradient-* their initial values (the bars were there, just transparent).
 */
const grad = (a: string, b: string, dir = 'to top') => ({ backgroundImage: `linear-gradient(${dir}, ${a}, ${b})` });
const SHADOW = { boxShadow: '0 1px 2px rgba(15,23,42,0.04), 0 4px 16px rgba(15,23,42,0.05)' };
const FOCUS = 'focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#009ef7]';

/** Header range control: compact calendar picker with presets (replaces the old dropdown). */
export function DashboardRangeSelect({ range, onChange }: { range: DashboardRange; onChange: (r: DashboardRange) => void }) {
  return <DateRangePicker range={range} onChange={onChange} />;
}

interface Props {
  data: DashboardData | null;
  range: DashboardRange;
  session: UserAccount | null;
  loading?: boolean;
  error?: string | null;
}

export default function DashboardOverview({ data, range, session, loading, error }: Props) {
  const t = data?.totals;
  const total = t?.total ?? 0;
  const pct = (n: number) => (total ? Math.round((n / total) * 100) : 0);
  const isDoctor = session?.role === 'DOCTOR';
  const canDoctors = session?.role === 'SUPER_ADMIN' || managerCan(session, 'doctors', 'read');
  const today = data?.range.today || range.to;
  const { from, to } = range;

  const cards: { label: string; value: React.ReactNode; hint: string; icon: React.ElementType; accent: [string, string]; ring: string; href?: string; testid: string }[] = [
    { label: 'Total Cases', value: total, hint: range.label, icon: FileText, accent: ['#334155', '#0f172a'], ring: 'text-slate-700 bg-slate-100', href: allReportsHref(from, to), testid: 'stat-total-cases' },
    { label: 'Pending', value: t?.pending ?? 0, hint: `${t?.unclaimed ?? 0} new \u00b7 ${t?.in_review ?? 0} in review`, icon: Clock, accent: ['#fbbf24', '#f97316'], ring: 'text-amber-600 bg-amber-50', href: allReportsHref(from, to, { status: 'OPEN' }), testid: 'stat-pending' },
    { label: 'Signed', value: t?.completed ?? 0, hint: `${pct(t?.completed ?? 0)}% of cases`, icon: CheckCircle2, accent: ['#34d399', '#14b8a6'], ring: 'text-emerald-600 bg-emerald-50', href: allReportsHref(from, to, { status: 'Completed' }), testid: 'stat-signed' },
    { label: 'Urgent', value: t?.urgent_open ?? 0, hint: `Open \u00b7 ${t?.urgent ?? 0} urgent in range`, icon: AlertTriangle, accent: ['#f43f5e', '#ec4899'], ring: 'text-rose-600 bg-rose-50', href: allReportsHref(from, to, { status: 'OPEN', urgent: true }), testid: 'stat-urgent' },
    { label: 'Today', value: t?.today ?? 0, hint: `Studies on ${dmy(today)}`, icon: Activity, accent: ['#38bdf8', '#009ef7'], ring: 'text-sky-600 bg-sky-50', href: allReportsHref(today, today), testid: 'stat-today' },
    isDoctor
      ? { label: 'Completion', value: `${pct(t?.completed ?? 0)}%`, hint: 'Signed / total', icon: CheckCircle2, accent: ['#818cf8', '#8b5cf6'], ring: 'text-indigo-600 bg-indigo-50', testid: 'stat-completion' }
      : { label: 'Radiologists', value: data?.doctorCount ?? 0, hint: 'On the panel', icon: Users, accent: ['#818cf8', '#8b5cf6'], ring: 'text-indigo-600 bg-indigo-50', href: canDoctors ? '/dashboard/doctors' : undefined, testid: 'stat-radiologists' },
  ];

  const panel = 'bg-white rounded-2xl border border-slate-200/80 p-3 sm:p-4 flex flex-col min-h-0 overflow-hidden';
  const head = (title: string, right?: React.ReactNode) => (
    <div className="flex items-center justify-between gap-2 mb-2 shrink-0">
      <h2 className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 truncate">{title}</h2>
      {right}
    </div>
  );
  const empty = <div className="flex-1 flex items-center justify-center text-xs text-slate-400">No cases in this range</div>;

  const donut = (segs: { k: string; n: number; hex: string }[], unit: string) => {
    const sum = segs.reduce((a, x) => a + x.n, 0);
    const R = 40, C = 2 * Math.PI * R;
    let off = 0;
    return (
      <div className="flex-1 min-h-0 flex items-center justify-center gap-4 sm:gap-6">
        <div className="relative h-full max-h-[150px] aspect-square min-h-[96px]">
          <svg viewBox="0 0 100 100" className="w-full h-full -rotate-90" role="img" aria-label={segs.map((x) => `${x.k} ${x.n}`).join(', ')}>
            <circle cx="50" cy="50" r={R} fill="none" stroke="#f1f5f9" strokeWidth="12" />
            {sum > 0 && segs.filter((x) => x.n > 0).map((x) => {
              const len = (x.n / sum) * C;
              const el = <circle key={x.k} cx="50" cy="50" r={R} fill="none" stroke={x.hex} strokeWidth="12" strokeDasharray={`${len} ${C - len}`} strokeDashoffset={-off}><title>{`${x.k}: ${x.n}`}</title></circle>;
              off += len;
              return el;
            })}
          </svg>
          <div className="absolute inset-0 flex flex-col items-center justify-center">
            <span className="text-xl font-bold tabular-nums text-slate-900 leading-none">{sum}</span>
            <span className="text-[10px] text-slate-400">{unit}</span>
          </div>
        </div>
        <ul className="space-y-1.5 text-xs min-w-0">
          {segs.map((x) => (
            <li key={x.k} className="flex items-center gap-2">
              <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ background: x.hex }} />
              <span className="text-slate-600 truncate">{x.k}</span>
              <span className="ml-auto pl-2 tabular-nums font-semibold text-slate-900">{x.n}</span>
              <span className="tabular-nums text-[10px] text-slate-400 w-8 text-right">{sum ? Math.round((x.n / sum) * 100) : 0}%</span>
            </li>
          ))}
        </ul>
      </div>
    );
  };

  // Cases over time
  const series = data?.series || [];
  const sMax = Math.max(0, ...series.map((s) => s.n));
  const niceTop = (() => {
    if (sMax <= 4) return 4;
    const p = Math.pow(10, Math.floor(Math.log10(sMax)));
    const m = [1, 2, 2.5, 5, 10].find((k) => k * p >= sMax) || 10;
    return m * p;
  })();
  const showCentres = session?.role !== 'CENTER';
  const casesWide = !showCentres; // when the centre panel is hidden, Cases takes the wide slot
  const bucketWord = data?.range.bucket === 'week' ? 'by week' : data?.range.bucket === 'month' ? 'by month' : 'by day';
  const seriesTotal = series.reduce((a, s) => a + s.n, 0);

  // Centres: vertical stacked columns in the wide top slot (up to 12)
  const centres = (data?.centres || []).slice(0, 12);
  const cMax = Math.max(0, ...centres.map((c) => c.total));
  const cNice = (() => {
    if (cMax <= 4) return 4;
    const p = Math.pow(10, Math.floor(Math.log10(cMax)));
    const m = [1, 2, 2.5, 5, 10].find((k) => k * p >= cMax) || 10;
    return m * p;
  })();
  const cTicks = [cNice, cNice / 2, 0];
  const parts = data?.bodyParts || [];
  const pMax = Math.max(1, ...parts.map((p) => p.n));
  const rev = data?.revenue;
  const monthLabel = (p: string) => new Date(`${p}-01T00:00:00Z`).toLocaleDateString('en-GB', { month: 'short', year: 'numeric', timeZone: 'UTC' });

  return (
    <div className={`flex-1 min-h-0 overflow-y-auto md:overflow-hidden bg-slate-50 p-3 sm:p-4 flex flex-col gap-3 ${loading ? 'opacity-70' : ''}`} data-testid="dashboard-overview" aria-busy={loading ? 'true' : 'false'}>
      {error && <div className="shrink-0 rounded-lg border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs text-rose-700" role="alert">{error}</div>}
      {/* KPI cards: each opens All Reports filtered to the same range */}
      <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-6 gap-2.5 sm:gap-3 shrink-0" data-testid="dashboard-stats">
        {cards.map((c) => {
          const Icon = c.icon;
          const body = (
            <>
              <div className="absolute inset-x-0 top-0 h-0.5" style={grad(c.accent[0], c.accent[1], 'to right')} />
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-[11px] font-medium text-slate-500 truncate">{c.label}</div>
                  <div className="text-2xl sm:text-[26px] font-bold tracking-tight text-slate-900 tabular-nums leading-tight">{c.value}</div>
                </div>
                <div className={`p-1.5 sm:p-2 rounded-xl shrink-0 ${c.ring}`}><Icon className="w-4 h-4" /></div>
              </div>
              <div className="flex items-center justify-between gap-1 mt-0.5">
                <span className="text-[10px] text-slate-400 truncate">{c.hint}</span>
                {c.href && <ArrowRight className="w-3 h-3 shrink-0 text-slate-300 group-hover:text-[#009ef7]" />}
              </div>
            </>
          );
          const cls = 'group relative overflow-hidden bg-white rounded-2xl border border-slate-200/80 px-3 py-2.5 sm:px-4 sm:py-3 block';
          return c.href ? (
            <Link key={c.label} href={c.href} className={`${cls} hover:border-[#009ef7]/60 hover:bg-sky-50/40 transition-colors ${FOCUS}`} style={SHADOW} data-testid={c.testid} aria-label={`${c.label}: ${c.value}. Open in All Reports`}>
              {body}
            </Link>
          ) : (
            <div key={c.label} className={cls} style={SHADOW} data-testid={c.testid}>{body}</div>
          );
        })}
      </div>

      {/* Super Admin revenue for the billing months the range touches */}
      {session?.role === 'SUPER_ADMIN' && (
        <div className="shrink-0 rounded-2xl border border-emerald-200/70 bg-white px-3 sm:px-4 py-2.5 flex items-center gap-x-4 gap-y-2 flex-wrap" style={{ ...SHADOW, ...grad('#ecfdf5', '#f0f9ff', 'to right') }} data-testid="dashboard-revenue">
          <div className="flex items-center gap-2 shrink-0">
            <div className="p-1.5 rounded-lg bg-emerald-100 text-emerald-700"><Wallet className="w-4 h-4" /></div>
            <div>
              <div className="text-xs font-semibold text-slate-800 leading-tight">Revenue</div>
              <div className="text-[10px] text-slate-400">
                {rev ? (rev.fromPeriod === rev.toPeriod ? monthLabel(rev.fromPeriod) : `${monthLabel(rev.fromPeriod)} \u2013 ${monthLabel(rev.toPeriod)}`) : '-'} · invoice months
              </div>
            </div>
          </div>
          {rev && (
            <div className="flex items-center gap-x-5 gap-y-1 flex-wrap">
              {([['Billing', rev.centerBilling, 'text-sky-700'], ['Doctor', rev.doctorPayouts, 'text-violet-700'], ['Referral', rev.referralPayouts || 0, 'text-amber-700'], ['Profit', rev.net, 'text-emerald-700']] as const).map(([k, v, c]) => (
                <div key={k} className="leading-tight">
                  <div className="text-[10px] uppercase tracking-wider text-slate-400">{k}</div>
                  <div className={`text-sm font-bold tabular-nums ${c}`}>{'\u20B9'}{(Number(v) || 0).toLocaleString('en-IN')}</div>
                </div>
              ))}
            </div>
          )}
          <Link href="/dashboard/invoices" className={`ml-auto text-xs font-semibold text-[#009ef7] hover:underline inline-flex items-center gap-1 shrink-0 rounded ${FOCUS}`}>
            Invoices <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>
      )}

      <div className="flex-1 min-h-0 grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 md:grid-rows-3 xl:grid-rows-2 gap-2.5 sm:gap-3">
        {showCentres ? (
          <div className={`${panel} min-h-[200px] md:col-span-2 xl:col-span-2`} style={SHADOW} data-testid="panel-centres">
            {head('Centre comparison', (
              <span className="flex items-center gap-2 text-[10px] text-slate-500 shrink-0">
                <span className="inline-flex items-center gap-1"><i className="w-2 h-2 rounded-sm" style={{ background: '#f59e0b' }} />Pending</span>
                <span className="inline-flex items-center gap-1"><i className="w-2 h-2 rounded-sm" style={{ background: '#10b981' }} />Signed</span>
              </span>
            ))}
            {centres.length === 0 ? empty : (
              <div className="flex-1 min-h-0 flex flex-col">
                <div className="flex-1 min-h-0 flex gap-2">
                  <div className="flex flex-col justify-between text-[10px] tabular-nums text-slate-400 text-right w-7 shrink-0 -my-1 pt-4">
                    {cTicks.map((v) => <span key={v}>{v}</span>)}
                  </div>
                  <div className="relative flex-1 min-w-0">
                    <div className="absolute inset-0 flex flex-col justify-between pointer-events-none pt-4">
                      <div className="border-t border-dashed border-slate-200" />
                      <div className="border-t border-dashed border-slate-200" />
                      <div className="border-t border-slate-300" />
                    </div>
                    <div className="absolute inset-0 flex items-end justify-center gap-1 sm:gap-1.5 px-0.5 pt-4" data-testid="centres-bars">
                      {centres.map((c) => {
                        const tip = `${c.name}: ${c.pending} pending, ${c.signed} signed`;
                        const href = c.id ? allReportsHref(from, to, { centerId: c.id }) : undefined;
                        const h = cNice ? (c.total / cNice) * 100 : 0;
                        const signedPct = c.total ? (c.signed / c.total) * 100 : 0;
                        const pendingPct = c.total ? (c.pending / c.total) * 100 : 0;
                        const body = (
                          <>
                            {c.total > 0 && <span className="text-[10px] font-semibold tabular-nums text-slate-700 leading-none mb-0.5">{c.total}</span>}
                            <div className="w-[70%] max-w-[40px] min-w-[12px] flex flex-col justify-end overflow-hidden rounded-t-[4px]" data-bar={c.total} style={{ height: `${Math.max(h, c.total ? 2 : 0)}%` }}>
                              {c.pending > 0 && <div className="w-full min-h-[2px]" style={{ height: `${pendingPct}%`, background: '#f59e0b' }} />}
                              {c.signed > 0 && <div className="w-full min-h-[2px]" style={{ height: `${signedPct}%`, background: '#10b981' }} />}
                            </div>
                          </>
                        );
                        const cls = `relative h-full flex-1 min-w-0 flex flex-col items-center justify-end rounded-sm ${FOCUS}`;
                        return href ? (
                          <Link key={c.id || c.name} href={href} title={tip} aria-label={tip} className={`${cls} hover:bg-slate-100/70`} data-testid="centre-row">{body}</Link>
                        ) : (
                          <div key={c.id || c.name} title={tip} className={cls} data-testid="centre-row">{body}</div>
                        );
                      })}
                    </div>
                  </div>
                </div>
                <div className="flex gap-2 mt-1 shrink-0">
                  <div className="w-7 shrink-0" />
                  <div className="flex-1 flex justify-center gap-1 sm:gap-1.5 px-0.5 min-w-0">
                    {centres.map((c) => (
                      <div key={c.id || c.name} className="flex-1 min-w-0 text-center text-[9px] sm:text-[10px] leading-tight text-slate-600 line-clamp-2 break-words" title={c.name}>{c.name}</div>
                    ))}
                  </div>
                </div>
                {(data?.centreCount || 0) > centres.length && (
                  <div className="text-[10px] text-slate-400 mt-1 shrink-0">+{(data?.centreCount || 0) - centres.length} more centres</div>
                )}
              </div>
            )}
          </div>
        ) : null}

        {/* Status mix: Pending + In Review + Signed = Total */}
        <div className={`${panel} min-h-[180px]`} style={SHADOW} data-testid="panel-status">
          {head('Status mix', <span className="text-[11px] text-slate-500">{pct(t?.completed ?? 0)}% signed</span>)}
          {total === 0 ? empty : donut([
            { k: 'Pending', n: t?.unclaimed ?? 0, hex: '#fbbf24' },
            { k: 'In Review', n: t?.in_review ?? 0, hex: '#38bdf8' },
            { k: 'Signed', n: t?.completed ?? 0, hex: '#10b981' },
          ], 'cases')}
        </div>

        {/* Cases over time */}
        <div className={`${panel} min-h-[180px] ${casesWide ? 'md:col-span-2 xl:col-span-2' : ''}`} style={SHADOW} data-testid="panel-cases">
          {head(`Cases \u00b7 ${range.label} \u00b7 ${bucketWord}`, (
            <span className="text-[11px] text-slate-500 shrink-0"><span className="font-semibold text-slate-900 tabular-nums" data-testid="cases-total">{seriesTotal}</span> total</span>
          ))}
          {series.length === 0 ? empty : (
            <div className="flex-1 min-h-0 overflow-y-auto pr-0.5" data-testid="cases-bars">
              {series.map((s) => {
                const isNow = s.from <= today && today <= s.to;
                const tip = `${s.from === s.to ? dmy(s.from) : `${dmy(s.from)} \u2013 ${dmy(s.to)}`}: ${s.n} case${s.n === 1 ? '' : 's'}`;
                return (
                  <Link key={s.key} href={allReportsHref(s.from, s.to)} title={tip} aria-label={tip} className={`grid grid-cols-[3.4rem_1fr_auto] items-center gap-2 h-[22px] rounded-sm hover:bg-slate-100/80 ${FOCUS}`}>
                    <span className="text-[10px] tabular-nums text-slate-500 text-right truncate">{s.label}</span>
                    <div className="h-3 bg-slate-100 rounded-full overflow-hidden">
                      {s.n > 0 ? (
                        <div className="h-full rounded-full" data-bar={s.n} style={{ width: `${niceTop ? Math.max((s.n / niceTop) * 100, 2) : 0}%`, ...(isNow ? grad('#0086d1', '#33b5ff', 'to right') : grad('#0ea5e9', '#7dd3fc', 'to right')) }} />
                      ) : (
                        <div className="h-full w-0" data-bar={0} />
                      )}
                    </div>
                    <span className="text-[11px] font-semibold tabular-nums text-slate-800 w-7 text-right">{s.n}</span>
                  </Link>
                );
              })}
            </div>
          )}
        </div>

        {/* Top body parts */}
        <div className={`${panel} min-h-[170px] ${showCentres ? '' : 'xl:col-span-2'}`} style={SHADOW} data-testid="panel-parts">
          {head('Top body parts', <Link href={allReportsHref(from, to)} className={`text-[11px] font-semibold text-[#009ef7] hover:underline inline-flex items-center gap-0.5 rounded ${FOCUS}`}>All Reports <ArrowRight className="w-3 h-3" /></Link>)}
          {parts.length === 0 ? empty : (
            <div className="flex-1 min-h-0 flex flex-col justify-start gap-2 pt-0.5 overflow-hidden">
              {parts.map((p, i) => (
                <div key={p.name} className="grid grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)_auto] items-center gap-2 text-xs">
                  <span className="truncate text-slate-700 font-medium" title={p.name}>{p.name}</span>
                  <div className="h-3 bg-slate-100 rounded-full overflow-hidden">
                    <div className="h-full rounded-full" style={{ width: `${(p.n / pMax) * 100}%`, opacity: 1 - i * 0.1, ...grad('#2dd4bf', '#06b6d4', 'to right') }} />
                  </div>
                  <span className="tabular-nums font-semibold text-slate-900 w-9 text-right">{p.n}</span>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Priority mix: same range and same source as the cards */}
        <div className={`${panel} min-h-[180px]`} style={SHADOW} data-testid="panel-priority">
          {head('Priority mix', <span className="text-[11px] text-slate-500">{t?.portable ?? 0} portable</span>)}
          {total === 0 ? empty : donut([
            { k: 'Urgent', n: t?.urgent ?? 0, hex: '#f43f5e' },
            { k: 'Routine', n: Math.max(0, total - (t?.urgent ?? 0)), hex: '#38bdf8' },
          ], 'cases')}
        </div>
      </div>
    </div>
  );
}
