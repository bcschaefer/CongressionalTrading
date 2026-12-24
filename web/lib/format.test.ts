import { expect, test } from 'vitest';
import { toBuckets, tradesIn } from '../components/charts/buckets';
import { formatRange, money, office, staleNotice, toMonths } from './format';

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
