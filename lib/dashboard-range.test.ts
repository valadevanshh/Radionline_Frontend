import assert from 'node:assert/strict';
import test from 'node:test';
import { addDays, allReportsHref, formatDayMonthYear, formatRangeTrigger, istToday, monthWeeks, presetRange, rangeFromDates, rangeFromQuery, rangeToQuery, isValidIso } from './dashboard-range';

const q = (s: string) => new URLSearchParams(s);
const T = '2026-12-06';

test('IST today rolls over at 18:30 UTC', () => {
  assert.equal(istToday(new Date('2026-12-05T18:29:00Z')), '2026-12-05');
  assert.equal(istToday(new Date('2026-12-05T18:30:00Z')), '2026-12-06');
});

test('presets cover the requested ranges with inclusive IST days', () => {
  assert.deepEqual([presetRange('today', T).from, presetRange('today', T).to], [T, T]);
  assert.deepEqual([presetRange('yesterday', T).from, presetRange('yesterday', T).to], ['2026-12-05', '2026-12-05']);
  assert.equal(presetRange('7d', T).from, '2026-11-30');
  assert.equal(presetRange('10d', T).from, '2026-11-27');
  assert.equal(presetRange('12d', T).from, '2026-11-25');
  assert.equal(presetRange('1m', T).from, '2026-11-07');
  assert.equal(presetRange('1y', T).from, '2025-12-07');
  assert.equal(presetRange('2y', T).from, '2024-12-07');
  assert.equal(presetRange('1m', '2026-03-31').from, '2026-03-01');
});

test('URL query round trip, default and invalid input', () => {
  assert.equal(rangeFromQuery(q(''), T).key, '7d');
  assert.equal(rangeFromQuery(q('range=bogus'), T).key, '7d');
  assert.equal(rangeFromQuery(q('range=2y'), T).from, '2024-12-07');
  const c = rangeFromQuery(q('from=2026-12-07&to=2026-12-01'), T); // swapped
  assert.deepEqual([c.key, c.from, c.to], ['custom', '2026-12-01', '2026-12-07']);
  const single = rangeFromQuery(q('from=2026-12-07'), T); // one day (any day, incl. tomorrow)
  assert.deepEqual([single.from, single.to, single.label], ['2026-12-07', '2026-12-07', '07-12-2026']);
  assert.equal(rangeFromQuery(q('from=2026-02-30&to=x'), T).key, '7d');
  assert.equal(rangeToQuery(presetRange('7d', T)), '');
  assert.equal(rangeToQuery(presetRange('1y', T)), 'range=1y');
  assert.equal(rangeToQuery(c), 'from=2026-12-01&to=2026-12-07');
  assert.ok(isValidIso('2024-02-29') && !isValidIso('2026-02-29'));
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
});

test('All Reports links carry the filters', () => {
  assert.equal(allReportsHref('2026-12-01', T), '/dashboard/all-reports?from=2026-12-01&to=2026-12-06');
  assert.equal(allReportsHref('2026-12-01', T, { status: 'OPEN', urgent: true }), '/dashboard/all-reports?from=2026-12-01&to=2026-12-06&status=OPEN&urgent=1');
  assert.equal(allReportsHref('2026-12-01', T, { centerId: 'ctr-1' }), '/dashboard/all-reports?from=2026-12-01&to=2026-12-06&center=ctr-1');
});


test('picker labels, preset matching and Sunday-start month grid', () => {
  assert.equal(formatDayMonthYear('2026-12-01'), '1 Dec 2026');
  assert.equal(formatDayMonthYear('2026-12-09', '2'), '9 Dec 26');
  assert.equal(formatRangeTrigger('2026-12-01', '2026-12-09'), '1 Dec 2026 \u2013 9 Dec 2026');
  assert.equal(formatRangeTrigger('2026-12-01', '2026-12-01'), '1 Dec 2026');
  const matched = rangeFromDates('2026-11-30', '2026-12-06', T);
  assert.equal(matched.key, '7d');
  const custom = rangeFromDates('2026-12-01', '2026-11-20', T);
  assert.deepEqual([custom.key, custom.from, custom.to], ['custom', '2026-11-20', '2026-12-01']);
  const weeks = monthWeeks(2026, 11); // December 2026 starts on Tuesday
  assert.equal(weeks.length, 5);
  assert.deepEqual(weeks[0], [null, null, '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05']);
  assert.equal(weeks[4][4], '2026-12-31');
  assert.equal(weeks[4][5], null);
});
