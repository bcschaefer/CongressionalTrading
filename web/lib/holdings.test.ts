import type { Holding } from '@ct/api/contract';
import { describe, expect, test } from 'vitest';
import { readHoldings, shortName } from './holdings';

const item = (name: string, ticker: string | null, min: number, max: number | null, more: Partial<Holding> = {}): Holding => ({ name, ticker, value: { min, max }, kind: 'asset', category: 'Stocks', owner: 'self', trades: 0, ...more });
const lines = (now: Holding[], before: Holding[] | null = null) => readHoldings(now, before).kinds.flatMap((kind) => kind.lines);

test('names lose the ticker and "Common Stock", but not what tells shares apart', () => {
  expect(shortName('Broadcom Inc. - Common Stock (AVGO)', 'AVGO')).toBe('Broadcom Inc.');
  expect(shortName('AVGO - Broadcom Inc.', 'AVGO')).toBe('Broadcom Inc.');
  expect(shortName('Alphabet Inc. - Class A (GOOGL)', 'GOOGL')).toBe('Alphabet Inc. - Class A');
  expect(shortName('Common Stock', null)).toBe('Common Stock');
});

describe('one report', () => {
  test('the same share in two accounts is one line, with both owners', () => {
    const [line, ...rest] = lines([item('Apple Inc. (AAPL)', 'AAPL', 1001, 15000), item('Apple Inc. - Common Stock (AAPL)', 'AAPL', 15001, 50000, { owner: 'spouse' })]);
    expect(rest).toEqual([]);
    expect(line).toMatchObject({ name: 'Apple Inc.', value: { min: 16002, max: 65000 }, middle: 40501, owners: ['self', 'spouse'] });
  });
  test('options stay apart from the shares', () => {
    expect(readHoldings([item('Apple', 'AAPL', 1001, 15000), item('Apple', 'AAPL', 1001, 15000, { category: 'Options' })], null).kinds).toHaveLength(2);
  });
  test('"over $1M" counts as $1M and marks the kind as open-ended', () => {
    const read = readHoldings([item('Trust', null, 1000001, null, { owner: 'spouse' }), item('Bank', null, 15001, 50000, { kind: 'liability', category: 'Liability' })], null);
    expect(read).toMatchObject({ assets: 1000001, debts: 32500.5, spouse: 1000001 });
    expect(read.kinds.map((kind) => [kind.name, kind.openEnded, kind.debt])).toEqual([['Stocks', true, false], ['Debts', false, true]]);
  });
  test('items with the value "None" are counted, not listed', () => {
    const read = readHoldings([item('Sold Corp', 'SOLD', 0, 0), item('Cash', null, 0, 1000)], null);
    expect(read.withoutValue).toBe(1);
    expect(read.kinds.flatMap((kind) => kind.lines.map((line) => line.name))).toEqual(['Cash']);
  });
});

describe('compared with the year before', () => {
  test('a different range is shown, the same range is not', () => {
    const [grown, same] = lines([item('Apple', 'AAPL', 50001, 100000), item('Visa', 'V', 1001, 15000)], [item('Apple', 'AAPL', 1001, 15000), item('Visa', 'V', 1001, 15000)]);
    expect(grown!.change).toEqual({ was: { min: 1001, max: 15000 } });
    expect(same!.change).toBeNull();
  });
  test('new and gone are only said of tickers', () => {
    const read = readHoldings([item('Nvidia Corp', 'NVDA', 1001, 15000), item('Farm', null, 1001, 15000)], [item('Visa Inc', 'V', 1001, 15000), item('Boat', null, 1001, 15000)]);
    expect(read.added.map((line) => line.name)).toEqual(['Nvidia Corp']);
    expect(read.gone.map((line) => line.name)).toEqual(['Visa Inc']);
  });
  test('a share listed without its ticker, or with the value "None", is neither new nor gone', () => {
    expect(readHoldings([item('Coca-Cola Company', 'KO', 1001, 15000)], [item('The Coca Cola Co', null, 1001, 15000)]).added).toEqual([]);
    expect(readHoldings([item('Visa Inc', 'V', 0, 0), item('Apple', 'AAPL', 1001, 15000)], [item('Visa Inc', 'V', 1001, 15000)]).gone).toEqual([]);
  });
  test('without an earlier report nothing is called new', () => {
    expect(lines([item('Nvidia Corp', 'NVDA', 1001, 15000)])[0]!.change).toBeNull();
  });
});
