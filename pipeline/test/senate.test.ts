import { expect, test } from 'vitest';
import { parseSenateAnnual } from '../src/parsers/senate-annual.ts';
import { parseSenatePtr } from '../src/parsers/senate-ptr.ts';
import { readRow } from '../src/sources/senate.ts';

const row = (cells: string[]) => `<tr>${cells.map((cell) => `<td>${cell}</td>`).join('')}</tr>`;
const report = (headers: string[], rows: string[][], total = rows.length) => `<h1>Periodic Transaction Report for 05/01/2026</h1>
  <h3>Transactions <small>(${total} transactions total)</small></h3>
  <table><thead><tr>${headers.map((name) => `<th>${name}</th>`).join('')}</tr></thead><tbody>${rows.map(row).join('')}</tbody></table>`;
const HEADERS = ['#', 'Transaction Date', 'Owner', 'Ticker', 'Asset Name', 'Asset Type', 'Type', 'Amount', 'Comment'];
const SALE = ['1', '04/02/2026', 'Spouse', '<a>EXMP</a>', 'Example Corp Common Stock', 'Stock', 'Sale (Partial)', '$15,001 - $50,000', '--'];

test('reads trades, partial sales, grey notes and missing tickers', () => {
  const bond = ['2', '04/03/2026', 'Joint', '--', 'Example City Bond<div class="text-muted">Rate: 4%</div>', 'Municipal Security', 'Purchase', 'Over $50,000,000', 'reinvested'];
  const { rows, problems } = parseSenatePtr(report(HEADERS, [SALE, bond]), '2026-05-01');
  expect(problems).toEqual([]);
  expect(rows[0]).toMatchObject({ owner: 'spouse', ticker: 'EXMP', side: 'sell', isPartial: true, tradedOn: '2026-04-02', amountMin: 15001, amountMax: 50000, comment: null });
  expect(rows[1]).toMatchObject({ owner: 'joint', ticker: null, assetName: 'Example City Bond', side: 'buy', amountMin: 50000001, amountMax: null, comment: 'Rate: 4% reinvested' });
});

test('columns are found by name, so a new order does not shift values', () => {
  const order = [7, 3, 1, 4, 6, 0, 2, 5, 8];
  const { rows } = parseSenatePtr(report(order.map((index) => HEADERS[index]!), [order.map((index) => SALE[index]!)]), '2026-05-01');
  expect(rows[0]).toMatchObject({ ticker: 'EXMP', side: 'sell', amountMin: 15001, tradedOn: '2026-04-02' });
});

test('a report that states more trades than were found is flagged', () => {
  expect(parseSenatePtr(report(HEADERS, [SALE], 3), '2026-05-01').problems).toEqual(['Report lists 3 transactions but 1 were found']);
});

test('a login or error page is an error, never an empty report', () => {
  expect(() => parseSenatePtr('<h1>Site under maintenance</h1>', '2026-05-01')).toThrow('not a transaction report');
  expect(() => parseSenateAnnual('<h1>Search</h1>')).toThrow('not an annual report');
});

test('annual report: assets, debts, and account headings without a value', () => {
  const html = `<section><h3>Part 3. Assets</h3><table><thead><tr><th></th><th>Asset</th><th>Asset Type</th><th>Owner</th><th>Value</th></tr></thead><tbody>
    ${row(['1', '<strong>Example Brokerage</strong>', 'Brokerage Account', 'Joint', '--'])}
    ${row(['1.1', '<strong><a>EXMP</a> - Example Corp</strong>', 'Corporate Securities<div class="muted">Stock</div>', 'Joint', '$100,001 - $250,000'])}
    ${['Non-Public Stock', 'Corporate Bond', 'Stock Option'].map((detail) => row(['2', '<strong>Example Holding</strong>', `Corporate Securities<div class="muted">${detail}</div>`, 'Self', '$1,001 - $15,000'])).join('')}
    </tbody></table></section>
    <section><h3>Part 7. Liabilities</h3><table><thead><tr><th>#</th><th>Debtor</th><th>Type</th><th>Amount</th><th>Creditor</th></tr></thead><tbody>
    ${row(['1', 'Self', 'Mortgage', '$250,001 - $500,000', 'Example Bank<div class="muted">Anytown</div>'])}</tbody></table></section>`;
  const { rows, problems } = parseSenateAnnual(html);
  expect(problems).toEqual([]);
  expect(rows).toMatchObject([
    { kind: 'asset', name: 'EXMP - Example Corp', ticker: 'EXMP', category: 'Stocks', owner: 'joint', valueMin: 100001, valueMax: 250000 },
    { category: 'Business' }, { category: 'Bonds' }, { category: 'Options' },
    { kind: 'liability', name: 'Example Bank', owner: 'self', valueMin: 250001, valueMax: 500000 },
  ]);
});

test('search results: amendments and paper filings are recognised', () => {
  const link = (path: string, title: string) => `<a href="${path}" target="_blank">${title}</a>`;
  const id = '00000000-1111-2222-3333-444444444444';
  expect(readRow(['Pat', 'Example', 'Example, Pat (Senator)', link(`/search/view/ptr/${id}/`, 'Periodic Transaction Report for 05/01/2026 (Amendment 2)'), '05/09/2026'], 'ptr'))
    .toMatchObject({ id: `senate:${id}`, amendmentNumber: 2, reportDate: '2026-05-01', filedOn: '2026-05-09', format: 'electronic' });
  expect(readRow(['Pat', 'Example', 'Example, Pat (Senator)', link(`/search/view/paper/${id}/`, 'Periodic Transaction Report'), '05/09/2026'], 'ptr')).toMatchObject({ format: 'scanned' });
});
