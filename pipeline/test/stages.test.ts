import { describe, expect, test } from 'vitest';
import { chooseReplacedRows, chooseSuperseded, firstDisclosures, type Row } from '../src/stages/amendments.ts';
import { matchFiler, type Seat } from '../src/stages/match.ts';

const seat = (bioguideId: string, firsts: string, lasts: string, extra: Partial<Seat> = {}): Seat => ({
  bioguideId, firsts: firsts.split(' '), lasts: lasts.split(' '), chamber: 'house', state: 'TX', district: 1, start: '2023-01-03', end: '2025-01-03', ...extra,
});
const filer = (filerFirst: string, filerLast: string, filerSeat: string | null, filedOn = '2024-05-01', chamber = 'house') => ({ filerFirst, filerLast, filerSeat, filedOn, chamber });

describe('matching a filer to a member', () => {
  test('the seat held at the time decides between two people with one name', () => {
    const seats = [seat('A000001', 'mike', 'example', { district: 4 }), seat('A000002', 'mike', 'example', { district: 9 })];
    expect(matchFiler(filer('Michael', 'Example', 'TX09'), seats).match?.bioguideId).toBe('A000002');
  });
  test('someone who left office long ago is never matched', () => {
    expect(matchFiler(filer('Mike', 'Example', 'TX01'), [seat('A000001', 'mike', 'example', { start: '1991-01-03', end: '1993-01-03' })])).toEqual({ match: null, doubt: false });
  });
  test('a member who changed district is still found', () => {
    expect(matchFiler(filer('Lucia Kay Ms', 'McExample', 'GA07'), [seat('A000001', 'lucy', 'mcexample', { state: 'GA', district: 6 })]).match?.bioguideId).toBe('A000001');
  });
  test('an ambiguous name is left unmatched rather than guessed', () => {
    const seats = [seat('A000001', 'mike', 'example', { chamber: 'senate' }), seat('A000002', 'mike', 'example', { chamber: 'senate', state: 'UT' })];
    expect(matchFiler(filer('Mike', 'Example', null, '2024-05-01', 'senate'), seats)).toEqual({ match: null, doubt: true });
  });
  test('a candidate who shares a surname and state with a member is not that member', () => {
    expect(matchFiler(filer('RODNEY', 'EXAMPLE', 'TX13'), [seat('A000001', 'danny k', 'example', { district: 7 })])).toEqual({ match: null, doubt: false });
  });
  test('a candidate who shares a first name and seat with a member is not that member', () => {
    expect(matchFiler(filer('DAVID W.', 'SAMPLE', 'TX01'), [seat('A000001', 'david', 'example')])).toEqual({ match: null, doubt: false });
  });
  test('the same seat and surname with another first name is left for a person to check', () => {
    expect(matchFiler(filer('Shelley', 'Example', 'TX01'), [seat('A000001', 'john', 'example')])).toEqual({ match: null, doubt: true });
  });
  test('married names and one-letter spelling differences are recognised', () => {
    expect(matchFiler(filer('Ashley Example', 'Newname', 'TX01'), [seat('A000001', 'ashley', 'example')]).match?.bioguideId).toBe('A000001');
    expect(matchFiler(filer('Nydia', 'Velasquez', 'TX01'), [seat('A000001', 'nydia', 'velazquez')]).match?.bioguideId).toBe('A000001');
  });
  test('listed legal names are recognised', () => {
    expect(matchFiler(filer('Rafael E', 'Cruz', null, '2024-05-01', 'senate'), [seat('C001098', 'ted', 'cruz', { chamber: 'senate', district: null })]).match?.bioguideId).toBe('C001098');
  });
});

const trade = (asset: string, extra: Partial<Row> = {}): Row => ({ asset, ticker: null, side: 'buy', traded_on: '2026-04-02', amount_min: 1001, owner: 'self', ...extra });

describe('amendments', () => {
  test('a Senate amendment replaces the report it restates, not another from the same day', () => {
    const base = { bioguide_id: 'A000001', report_date: '2026-05-01', superseded_by: null };
    const replaced = chooseSuperseded([
      { ...base, id: 'bonds', amendment_number: 0, rows: [trade('Example City Bond')] },
      { ...base, id: 'stocks', amendment_number: 0, rows: [trade('Example Corp'), trade('Sample Industries')] },
      { ...base, id: 'stocks-1', amendment_number: 1, rows: [trade('Example Corp', { amount_min: 15001 }), trade('Sample Industries')] },
      { ...base, id: 'stocks-2', amendment_number: 2, rows: [trade('Example Corp', { amount_min: 15001 })] },
    ]);
    expect([...replaced]).toEqual([['stocks', 'stocks-1'], ['stocks-1', 'stocks-2']]);
  });

  test('an amendment dated a day off is linked only if the trades agree', () => {
    const base = { bioguide_id: 'A000001', superseded_by: null };
    const replaced = chooseSuperseded([
      { ...base, id: 'same', report_date: '2026-05-02', amendment_number: 0, rows: [trade('Example Corp'), trade('Sample Industries')] },
      { ...base, id: 'other', report_date: '2026-05-01', amendment_number: 0, rows: [trade('Unrelated Holdings')] },
      { ...base, id: 'fix', report_date: '2026-05-03', amendment_number: 1, rows: [trade('Example Corp'), trade('Sample Industries')] },
      { ...base, id: 'stray', report_date: '2026-05-03', amendment_number: 1, rows: [trade('Nothing Alike')] },
    ]);
    expect([...replaced]).toEqual([['same', 'fix']]);
  });

  test('a House row marked "Amended" or "Deleted" retires the row it corrects', () => {
    const row = (filing_id: string, filed_on: string, row_status: string, extra: Partial<Row> = {}) => ({ ...trade('Example Corp', { ticker: 'EXMP', ...extra }), filing_id, line_no: 1, bioguide_id: 'A000001', filed_on, row_status, is_active: true });
    const replaced = chooseReplacedRows([
      row('first', '2026-04-10', 'new', { traded_on: '2026-01-29' }),
      row('unrelated', '2026-04-11', 'new', { traded_on: '2025-06-01', side: 'sell', amount_min: 50001 }),
      row('fix', '2026-04-20', 'amended', { traded_on: '2026-03-29' }),
    ]);
    expect([...replaced.keys()]).toEqual(['first/1']);
    expect(replaced.get('first/1')!.correction.filing_id).toBe('fix');
    // Bought one day and sold a few days later: a separate trade.
    expect([...chooseReplacedRows([row('bought', '2026-04-10', 'new', { traded_on: '2026-04-01' }), row('sold', '2026-04-20', 'amended', { traded_on: '2026-04-03', side: 'sell' })]).keys()]).toEqual([]);
  });

  test('a correction keeps the date a trade was first disclosed', () => {
    const dated = (line_no: number, asset: string, extra: Partial<Row> = {}, first_filed_on: string | null = null) => ({ ...trade(asset, extra), line_no, first_filed_on });
    const older = { filed_on: '2026-04-20', rows: [dated(1, 'Example Corp'), dated(2, 'Sample Industries', {}, '2026-04-10')] };
    const newer = { rows: [dated(1, 'Sample Industries', { amount_min: 15001 }), dated(2, 'Example Corp'), dated(3, 'Example Corp'), dated(4, 'Forgotten Holdings')] };
    // Line 3 repeats a trade listed only once before, and line 4 is new: both count from the correction.
    expect([...firstDisclosures(older, newer)].sort((a, b) => a[0] - b[0])).toEqual([[1, '2026-04-10'], [2, '2026-04-20']]);
  });
});
