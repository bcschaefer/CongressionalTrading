import { expect, test } from 'vitest';
import { addDays, normalizeTicker, parseDate, parseRange, repairTradeDate, tidyCase } from '../src/lib/values.ts';

test.each([
  ['$1,001 - $15,000', { min: 1001, max: 15000 }],
  ['$50,001 -\n$100,000', { min: 50001, max: 100000 }],
  ['Over $50,000,000', { min: 50000001, max: null }],
  ['Spouse/DC Over $1,000,000', { min: 1000001, max: null }],
  ['None (or less than $1,001)', { min: 0, max: 1000 }],
  ['$971.00', { min: 971, max: 971 }],
  ['Undetermined', null],
  ['--', null],
])('amount %j', (text, expected) => expect(parseRange(text)).toEqual(expected));

test('impossible dates are rejected, not rolled over', () => {
  expect(parseDate('02/30/2024')).toBeNull();
  expect(parseDate('2/29/2024')).toBe('2024-02-29');
});

test('a mistyped year is repaired from the filing date and flagged', () => {
  expect(repairTradeDate('3031-05-04', ['2021-05-20'])).toEqual({ date: '2021-05-04', corrected: true });
  expect(repairTradeDate('2022-12-28', ['2022-01-14'])).toEqual({ date: '2021-12-28', corrected: true });
  expect(repairTradeDate('2021-05-04', ['2021-05-20'])).toEqual({ date: '2021-05-04', corrected: false });
});

test('date arithmetic is safe at the end of a month', () => {
  expect(addDays('2026-03-31', -31)).toBe('2026-02-28');
  expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
});

test.each([['BRK/B', 'BRK.B'], ['BRKB', 'BRK.B'], ['brk-b', 'BRK.B'], ['FB', 'META'], ['FI', 'FISV'], ['N/A', null], ['--', null]])('ticker %s', (raw, expected) => expect(normalizeTicker(raw)).toBe(expected));

test.each([['FS ENERgY FUND', 'FS ENERGY FUND'], ['schlumberger N.V.', 'Schlumberger N.V.'], ['iShares Core', 'iShares Core'], ['McDonald', 'McDonald'], ['eBay Inc.', 'eBay Inc.']])('capitals in %s', (raw, expected) => expect(tidyCase(raw)).toBe(expected));
