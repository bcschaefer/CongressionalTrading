import type { MemberSummary } from '@ct/api/contract';
import { expect, test } from 'vitest';
import { sortMembers, type SortKey } from './sort-members';

const member = (id: string, trades: number, late: number, edge: number | null, estimate: number | null): MemberSummary => ({
  id, name: id, party: 'D', chamber: 'house', state: 'CA', district: 1, inOffice: true, trades, buys: 0, sells: 0, late, lastTradedOn: trades ? `2026-01-${10 + trades}` : null, scannedReports: 0,
  market: { compared: trades, ahead: 0, edge }, netWorth: estimate === null ? null : { year: 2025, estimate },
});
const members = [member('Ames', 5, 0, -2.5, -400), member('Bell', 0, 0, null, null), member('Cole', 9, 3, 1.5, 900), member('Dunn', 5, 1, 0, 0)];

test.each<[SortKey, string, string]>([
  ['market', 'Cole Dunn Ames Bell', 'Ames Dunn Cole Bell'],
  ['worth', 'Cole Dunn Ames Bell', 'Ames Dunn Cole Bell'],
  ['late', 'Cole Dunn Ames Bell', 'Ames Dunn Cole Bell'],
  ['trades', 'Cole Ames Dunn Bell', 'Ames Dunn Cole Bell'],
  ['recent', 'Cole Ames Dunn Bell', 'Ames Dunn Cole Bell'],
  ['name', 'Ames Bell Cole Dunn', 'Dunn Cole Bell Ames'],
])('by %s, with nothing to compare always last', (key, normal, reversed) => {
  expect(sortMembers(members, key, false).map(({ id }) => id).join(' ')).toBe(normal);
  expect(sortMembers(members, key, true).map(({ id }) => id).join(' ')).toBe(reversed);
});
