import { parse, type HTMLElement } from 'node-html-parser';
import { addDays, clean, normalizeTicker, parseDate, parseOwner, parseRange, repairTradeDate } from '../lib/values.ts';
import type { Parsed, Transaction } from './types.ts';

/** Reads a table by its header names, so an added or reordered column cannot shift values. */
export function readTable(table: HTMLElement): { cell: (name: string) => HTMLElement | undefined; row: HTMLElement }[] {
  const headers = table.querySelectorAll('thead th').map((th) => clean(th.textContent).toLowerCase());
  return table.querySelectorAll('tbody tr').map((row) => {
    const cells = row.querySelectorAll('td');
    return { row, cell: (name) => cells[headers.indexOf(name)] };
  });
}

/** Parses an electronically filed Senate Periodic Transaction Report. */
export function parseSenatePtr(html: string, filedOn: string | null): Parsed<Transaction> {
  const document = parse(html);
  const rows: Transaction[] = [];
  const problems: string[] = [];
  const table = document
    .querySelectorAll('table')
    .find((candidate) => candidate.querySelectorAll('th').some((th) => clean(th.textContent) === 'Transaction Date'));
  if (!table) {
    // An honest "nothing here" differs from a page we failed to recognise.
    if (!/periodic transaction report/i.test(document.textContent)) throw new Error('Page is not a transaction report');
    return { rows, problems };
  }

  for (const { row, cell } of readTable(table)) {
    const text = (name: string) => clean(cell(name)?.textContent);
    const type = text('type').toLowerCase();
    const side = /purchase/.test(type) ? 'buy' : /sale/.test(type) ? 'sell' : /exchange/.test(type) ? 'exchange' : null;
    const amount = parseRange(text('amount'));
    const traded = repairTradeDate(parseDate(text('transaction date')), [filedOn && addDays(filedOn, 0)]);
    // Extra lines in the asset cell hold bond rates, option strikes and so on.
    const assetCell = cell('asset name');
    const details = clean(assetCell?.querySelectorAll('.text-muted, .muted').map((node) => node.textContent).join(' '));
    assetCell?.querySelectorAll('.text-muted, .muted').forEach((node) => node.remove());
    const assetName = clean(assetCell?.textContent);
    if (!side || !amount || !traded || !assetName) {
      problems.push(clean(row.textContent).slice(0, 160));
      continue;
    }
    // Exchanges list two symbols, one per line. The first is what was given up.
    const reported = text('ticker').split(' ').find((value) => value && value !== '--') ?? null;
    const note = [details, text('comment')].filter((value) => value && value !== '--').join(' ');
    rows.push({
      owner: parseOwner(text('owner')),
      assetName,
      assetType: text('asset type') || null,
      tickerReported: reported,
      ticker: normalizeTicker(reported),
      side,
      isPartial: /partial/.test(type),
      tradedOn: traded.date,
      dateCorrected: traded.corrected,
      notifiedOn: null,
      amountMin: amount.min,
      amountMax: amount.max,
      comment: note || null,
      rowStatus: 'new',
    });
  }
  // The page states how many transactions it holds, which makes a free checksum.
  const stated = clean(document.textContent).match(/\((\d+) transactions? total\)/i);
  const seen = rows.length + problems.length;
  if (stated && Number(stated[1]) !== seen) problems.push(`Report lists ${stated[1]} transactions but ${seen} were found`);
  return { rows, problems };
}

/** The main text of a cell, without the small grey notes underneath it. */
export function mainText(cell: HTMLElement | undefined): string {
  if (!cell) return '';
  const copy = parse(cell.innerHTML);
  copy.querySelectorAll('.muted, .text-muted').forEach((node) => node.remove());
  return clean(copy.textContent);
}
