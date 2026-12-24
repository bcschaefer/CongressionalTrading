import { readFile } from 'node:fs/promises';
import { describe, expect, test } from 'vitest';
import { parseHouseAnnual } from '../src/parsers/house-annual.ts';
import { parseHousePtr } from '../src/parsers/house-ptr.ts';

const pdf = async (name: string) => new Uint8Array(await readFile(new URL(`fixtures/${name}.pdf`, import.meta.url)));
const brief = (row: Awaited<ReturnType<typeof parseHousePtr>>['rows'][number]) => [row.owner, row.assetName, row.ticker, row.side, row.tradedOn, row.amountMin, row.amountMax, row.rowStatus];

describe('House transaction reports', () => {
  test('2014 layout, without asset type codes', async () => {
    const { rows, problems } = await parseHousePtr(await pdf('house-ptr-2014'), '2014-03-20');
    expect(problems).toEqual([]);
    expect(rows.map(brief)).toEqual([
      ['self', 'Cardinal Health, Inc.', 'CAH', 'sell', '2014-02-27', 1001, 15000, 'new'],
      ['self', 'Merck & Company, Inc. Common stock', 'MRK', 'buy', '2014-02-07', 15001, 50000, 'new'],
      ['self', 'Schlumberger N.V.', 'SLB', 'buy', '2014-02-26', 15001, 50000, 'new'],
      ['self', 'Wal-Mart stores, Inc.', 'WMT', 'sell', '2014-02-25', 15001, 50000, 'new'],
    ]);
  });

  test('a long name that runs into the transaction type is not dropped', async () => {
    const { rows, problems } = await parseHousePtr(await pdf('house-ptr-glued-type'), '2022-02-10');
    expect(problems).toEqual([]);
    expect(rows).toHaveLength(5);
    expect(brief(rows[3]!)).toEqual(['joint', 'JP Morgan Chase & Co.', 'JPM', 'buy', '2022-01-31', 1001, 15000, 'new']);
    expect(rows[1]!.assetName).toBe('FS ENERGY & POWER FUND COMMON');
  });

  test('amended rows are marked and lose their transaction ID', async () => {
    const { rows } = await parseHousePtr(await pdf('house-ptr-amended'), '2024-01-16');
    expect(rows.map((row) => row.rowStatus)).toEqual(['amended', 'amended', 'new']);
    expect(rows[0]).toMatchObject({ assetName: 'BOEING CO NOTE CALL MAKE WHOLE 3.62500% 02/01/2031', ticker: null, assetType: 'CS', tradedOn: '2023-09-15', notifiedOn: '2023-09-25' });
  });

  test('a scanned image gives no rows instead of an error', async () => {
    expect(await parseHousePtr(await pdf('house-ptr-scanned'), '2025-01-10')).toEqual({ rows: [], problems: [] });
  });
});

test('House annual report: assets, owners, brackets split over two lines, and debts', async () => {
  const { rows, problems } = await parseHouseAnnual(await pdf('house-annual-2017'));
  expect(problems).toEqual([]);
  const assets = rows.filter((row) => row.kind === 'asset');
  const debts = rows.filter((row) => row.kind === 'liability');
  expect([assets.length, debts.length]).toEqual([52, 2]);
  expect(assets[0]).toMatchObject({ name: 'Charles Schwab Bank', owner: 'joint', category: 'Cash', valueMin: 15001, valueMax: 50000 });
  expect(assets[10]).toMatchObject({ name: 'Spouse IRA > DFA Emerging Markets Core Equity', owner: 'spouse', valueMin: 50001, valueMax: 100000 });
  expect(assets.at(-1)!.name).toBe('Wells Fargo Bank West, N.A.');
  expect(debts[0]).toMatchObject({ name: 'Wells Fargo Home Mortgage', owner: 'joint', valueMin: 250001, valueMax: 500000 });
});
