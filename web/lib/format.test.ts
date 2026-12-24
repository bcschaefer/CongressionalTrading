import { expect, test } from 'vitest';
import { toBuckets, tradesIn } from '../components/charts/buckets';
import { readRange } from '../components/charts/date-range';
import { formatRange, money, monthsBefore, office, staleNotice, toMonths } from './format';

test.each([[950, '$950'], [15000, '$15K'], [1_250_000, '$1.3M'], [999_999, '$1M'], [3.4e9, '$3.4B'], [-67_000_000, '−$67M']])('money %d', (value, expected) => expect(money(value)).toBe(expected));

test('ranges stay ranges', () => {
  expect(formatRange({ min: 1001, max: 15000 })).toBe('$1K to $15K');
  expect(formatRange({ min: 50_000_001, max: null })).toBe('over $50M');
  expect(formatRange({ min: 971, max: 971 })).toBe('$971');
});

const point = (on: string, side: 'buy' | 'sell' | 'exchange', max: number | null = 15000, days: number | null = 20) => ({ on, side, min: 1001, max, days, label: 'EXMP' });

test.each(['2024-02-29', '2026-03-31', '2026-12-31', '2027-01-01'])('the current month has a bar on %s, a kind of day that used to break the charts', (day) => {
  for (const width of [20, 60, 1000]) {
    const { buckets } = toBuckets([], [new Date('2023-01-31'), new Date(day)], width);
    expect(buckets.at(-1)!.start <= new Date(day) && buckets.at(-1)!.end > new Date(day)).toBe(true);
    expect(new Set(buckets.map((bucket) => bucket.label)).size).toBe(buckets.length);
  }
});

test('buckets keep empty periods and lose no trades', () => {
  const months = toMonths([
    point('2024-01-31', 'buy'), point('2024-12-31', 'sell'), point('2024-12-01', 'sell', null), point('2024-12-01', 'exchange'),
  ]);
  for (const width of [20, 60, 1000]) {
    const { buckets } = toBuckets(months, [new Date('2024-01-01'), new Date('2024-12-31')], width);
    expect(buckets.reduce((sum, bucket) => sum + bucket.buys + bucket.sells, 0)).toBe(3);
  }
  const { buckets } = toBuckets(months, [new Date('2024-01-01'), new Date('2024-12-31')], 1000);
  expect(buckets).toHaveLength(12);
  expect(buckets[11]!.sellValue).toEqual({ min: 2002, max: null });
  expect(tradesIn(buckets[1]!, { member: 'A000001' })).toBe('/trades?member=A000001&from=2024-02-01&to=2024-02-29');
});

test('chosen dates: only trades inside them count, and bars stop at them', () => {
  const days = toMonths([point('2025-03-14', 'buy'), point('2025-03-15', 'buy'), point('2025-03-15', 'buy'), point('2025-06-20', 'sell'), point('2025-06-21', 'sell')], 'day');
  for (const [width, unit] of [[1000, 'day'], [300, 'week'], [100, 'month'], [15, 'quarter']] as const) {
    const read = toBuckets(days, [new Date('2025-03-15'), new Date('2025-06-20')], width, true);
    expect(read.unit).toBe(unit);
    expect(read.buckets.reduce((sum, bucket) => [sum[0]! + bucket.buys, sum[1]! + bucket.sells], [0, 0])).toEqual([2, 1]);
    expect([read.buckets[0]!.start, read.buckets.at(-1)!.end].map((day) => day.toISOString().slice(0, 10))).toEqual(['2025-03-15', '2025-06-21']);
    expect(new Set(read.buckets.map((bucket) => bucket.label)).size).toBe(read.buckets.length);
  }
  const { buckets } = toBuckets(days, [new Date('2025-03-15'), new Date('2025-06-20')], 100, true);
  expect(buckets.map((bucket) => bucket.label)).toEqual(['Mar 15, 2025 to Mar 31, 2025', 'April 2025', 'May 2025', 'Jun 1, 2025 to Jun 20, 2025']);
  expect(tradesIn(buckets[0]!)).toBe('/trades?from=2025-03-15&to=2025-03-31');
});

test('a range that makes no sense shows everything', () => {
  const read = (query: string) => readRange(new URLSearchParams(query), '2020-01-01', '2026-12-31');
  expect(read('range=6m')).toEqual({ from: '2026-06-30', to: '2026-12-31', preset: '6m' });
  expect(read('range=ytd')).toMatchObject({ from: '2026-01-01', preset: 'ytd' });
  expect(read('from=2021-02-01&to=2021-03-01')).toEqual({ from: '2021-02-01', to: '2021-03-01', preset: null });
  for (const query of ['', 'range=9y', 'range=toString', 'from=2021-03-01&to=2021-02-01', 'from=2021-03-01&to=2021-03-02', 'from=0002-01-01&to=2021-03-01', 'from=2021-03-01&to=2030-01-01', 'from=x&to=y']) {
    expect(read(query), query).toEqual({ from: '2020-01-01', to: '2026-12-31', preset: 'all' });
  }
});

test('months before the 31st end on a real day', () => {
  expect(monthsBefore('2026-05-31', 3)).toBe('2026-02-28');
  expect(monthsBefore('2026-03-31', 1)).toBe('2026-02-28');
  expect(monthsBefore('2024-02-29', 12)).toBe('2023-02-28');
  expect(monthsBefore('2026-01-15', 1)).toBe('2025-12-15');
});

test('House seats use the short form, Senate seats name the state', () => {
  expect(office({ state: 'CA', district: 11, chamber: 'house', inOffice: true })).toBe('CA-11');
  expect(office({ state: 'WY', district: 0, chamber: 'house', inOffice: true })).toBe('WY at large');
  expect(office({ state: 'NY', district: null, chamber: 'senate', inOffice: true })).toBe('Senator for New York');
  expect(office({ state: 'NY', district: null, chamber: 'senate', inOffice: false })).toBe('Former senator for New York');
});

test('visitors are told which chamber is out of date', () => {
  const now = new Date('2026-12-24T12:00:00Z');
  const house = { chamber: 'house' as const, updatedAt: '2026-12-24T10:00:00Z' };
  expect(staleNotice([house, { chamber: 'senate', updatedAt: '2026-12-22T10:00:00Z' }], now)).toBeNull();
  expect(staleNotice([house, { chamber: 'senate', updatedAt: '2026-11-13T10:00:00Z' }], now)).toBe('Senate reports were last updated on Nov 13, 2026. Newer trades are missing.');
  expect(staleNotice([house, { chamber: 'senate', updatedAt: null }], now)).toBe('Senate reports have not been loaded.');
});
