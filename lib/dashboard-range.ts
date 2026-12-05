/**
 * Dashboard date range: presets, URL query (?range=7d or ?from=YYYY-MM-DD&to=YYYY-MM-DD),
 * IST calendar days. Pure functions (no React) so they are unit tested.
 */
export type RangeKey = 'today' | 'yesterday' | '7d' | '10d' | '12d' | '1m' | '1y' | '2y' | 'custom';

export const RANGE_PRESETS: { key: Exclude<RangeKey, 'custom'>; label: string }[] = [
  { key: 'today', label: 'Today' },
  { key: 'yesterday', label: 'Yesterday' },
  { key: '7d', label: 'Last 7 days' },
  { key: '10d', label: 'Last 10 days' },
  { key: '12d', label: 'Last 12 days' },
  { key: '1m', label: 'Last 1 month' },
  { key: '1y', label: 'Last 1 year' },
  { key: '2y', label: 'Last 2 years' },
];
export const DEFAULT_RANGE: Exclude<RangeKey, 'custom'> = '7d';

export interface DashboardRange {
  key: RangeKey;
  from: string; // YYYY-MM-DD (IST)
  to: string; // YYYY-MM-DD (IST)
  label: string;
}

const ISO = /^\d{4}-\d{2}-\d{2}$/;

/** Today's calendar date in India (YYYY-MM-DD), whatever the browser's time zone. */
export function istToday(now: Date = new Date()): string {
  return new Date(now.getTime() + 330 * 60000).toISOString().slice(0, 10);
}

function toDate(iso: string): Date {
  return new Date(`${iso}T00:00:00Z`);
}
function fmt(d: Date): string {
  return d.toISOString().slice(0, 10);
}
export function addDays(iso: string, n: number): string {
  const d = toDate(iso);
  d.setUTCDate(d.getUTCDate() + n);
  return fmt(d);
}
/** Same day n months earlier (clamped to month end), e.g. 31-03 -1m -> 28/29-02. */
function addMonths(iso: string, n: number): string {
  const d = toDate(iso);
  const day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + n);
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(day, last));
  return fmt(d);
}
export function isValidIso(s?: string | null): s is string {
  if (!s || !ISO.test(s)) return false;
  return fmt(toDate(s)) === s;
}
/** DD-MM-YYYY for labels. */
export function dmy(iso: string): string {
  return `${iso.slice(8, 10)}-${iso.slice(5, 7)}-${iso.slice(0, 4)}`;
}

export function presetRange(key: Exclude<RangeKey, 'custom'>, today: string = istToday()): DashboardRange {
  const label = RANGE_PRESETS.find((p) => p.key === key)?.label || key;
  const days = (n: number) => addDays(today, -(n - 1));
  const from =
    key === 'today' ? today
    : key === 'yesterday' ? addDays(today, -1)
    : key === '7d' ? days(7)
    : key === '10d' ? days(10)
    : key === '12d' ? days(12)
    : key === '1m' ? addDays(addMonths(today, -1), 1)
    : key === '1y' ? addDays(addMonths(today, -12), 1)
    : addDays(addMonths(today, -24), 1);
  const to = key === 'yesterday' ? addDays(today, -1) : today;
  return { key, from, to, label };
}

/** Range from the URL query; anything invalid falls back to the default (Last 7 days). */
export function rangeFromQuery(q: { get(name: string): string | null }, today: string = istToday()): DashboardRange {
  const from = q.get('from');
  const to = q.get('to');
  if (isValidIso(from) || isValidIso(to)) {
    let a = isValidIso(from) ? from : (to as string);
    let b = isValidIso(to) ? to : (from as string);
    if (a > b) [a, b] = [b, a];
    return { key: 'custom', from: a, to: b, label: a === b ? dmy(a) : `${dmy(a)} \u2192 ${dmy(b)}` };
  }
  const key = q.get('range') as RangeKey | null;
  const preset = RANGE_PRESETS.find((p) => p.key === key);
  return presetRange(preset ? preset.key : (DEFAULT_RANGE as Exclude<RangeKey, 'custom'>), today);
}

/** Query string for a range (no leading '?'); the default range keeps the URL clean. */
export function rangeToQuery(r: Pick<DashboardRange, 'key' | 'from' | 'to'>): string {
  if (r.key === 'custom') return `from=${r.from}&to=${r.to}`;
  return r.key === DEFAULT_RANGE ? '' : `range=${r.key}`;
}

const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "1 Dec 2026" (year: '2' -> "1 Dec 26"), matching the compact picker labels. */
export function formatDayMonthYear(iso: string, year: 'full' | '2' = 'full'): string {
  const y = iso.slice(0, 4);
  const mon = MONTHS_SHORT[Number(iso.slice(5, 7)) - 1] || '';
  const d = String(Number(iso.slice(8, 10)));
  return `${d} ${mon} ${year === '2' ? y.slice(2) : y}`;
}

/** Trigger label: "1 Dec 2026" or "1 Dec 2026 – 9 Dec 2026". */
export function formatRangeTrigger(from: string, to: string): string {
  const a = formatDayMonthYear(from);
  const b = formatDayMonthYear(to);
  return a === b ? a : `${a} \u2013 ${b}`;
}

/** If from/to match a preset (IST today), keep that key; otherwise a custom range. */
export function rangeFromDates(from: string, to: string, today: string = istToday()): DashboardRange {
  const a = from <= to ? from : to;
  const b = from <= to ? to : from;
  for (const p of RANGE_PRESETS) {
    const r = presetRange(p.key, today);
    if (r.from === a && r.to === b) return r;
  }
  return { key: 'custom', from: a, to: b, label: a === b ? dmy(a) : `${dmy(a)} \u2192 ${dmy(b)}` };
}

/** Sunday-start weeks for one calendar month; leading/trailing cells are null. */
export function monthWeeks(year: number, month0: number): (string | null)[][] {
  const first = new Date(Date.UTC(year, month0, 1));
  const startDow = first.getUTCDay();
  const last = new Date(Date.UTC(year, month0 + 1, 0)).getUTCDate();
  const cells: (string | null)[] = Array(startDow).fill(null);
  for (let d = 1; d <= last; d++) {
    cells.push(`${year}-${String(month0 + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`);
  }
  while (cells.length % 7) cells.push(null);
  const weeks: (string | null)[][] = [];
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));
  return weeks;
}

/** All Reports link pre-filtered to a date range (+ optional status / urgent / centre). */
export function allReportsHref(from: string, to: string, extra: { status?: 'OPEN' | 'Completed'; urgent?: boolean; centerId?: string } = {}): string {
  const q = new URLSearchParams({ from, to });
  if (extra.status) q.set('status', extra.status);
  if (extra.urgent) q.set('urgent', '1');
  if (extra.centerId) q.set('center', extra.centerId);
  return `/dashboard/all-reports?${q.toString()}`;
}
