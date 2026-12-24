import { parse, type HTMLElement } from 'node-html-parser';
import { clean, normalizeTicker, parseOwner, parseRange } from '../lib/values.ts';
import { senateCategory } from './categories.ts';
import { mainText, readTable } from './senate-ptr.ts';
import type { Holding, Parsed } from './types.ts';

/** Parses assets (Part 3) and liabilities (Part 7) from a Senate annual report. */
export function parseSenateAnnual(html: string): Parsed<Holding> {
  const document = parse(html);
  const rows: Holding[] = [];
  const problems: string[] = [];
  const headings = document.querySelectorAll('h3');
  if (!headings.some((heading) => /part 3\. assets/i.test(clean(heading.textContent)))) {
    throw new Error('Page is not an annual report');
  }

  const tableUnder = (title: RegExp): HTMLElement | null => {
    const heading = headings.find((candidate) => title.test(clean(candidate.textContent)));
    return heading?.closest('section')?.querySelector('table') ?? null;
  };

  const assets = tableUnder(/part 3\. assets/i);
  for (const { cell } of assets ? readTable(assets) : []) {
    const nameCell = cell('asset');
    const name = clean(nameCell?.querySelector('strong')?.textContent ?? nameCell?.textContent);
    const raw = clean(cell('value')?.textContent);
    // "--" marks an account whose contents are itemised in the rows below it.
    if (!name || !raw || raw === '--' || /unascertainable|undetermined/i.test(raw)) continue;
    const value = parseRange(raw);
    const assetType = mainText(cell('asset type'));
    // Listed shares, private companies, bonds and options are all "Corporate Securities", with the kind in smaller print.
    const detail = clean(cell('asset type')?.querySelector('.muted')?.textContent);
    if (!value) {
      problems.push(`${name.slice(0, 60)} | ${raw}`);
      continue;
    }
    const symbol = name.match(/^([A-Z][A-Z0-9.\-/]{0,6}) - /)?.[1] ?? null;
    rows.push({
      kind: 'asset', name, assetType: assetType || null, category: senateCategory(assetType, detail),
      owner: parseOwner(cell('owner')?.textContent), ticker: normalizeTicker(symbol),
      valueMin: value.min, valueMax: value.max,
    });
  }

  const liabilities = tableUnder(/part 7\. liabilities/i);
  for (const { cell } of liabilities ? readTable(liabilities) : []) {
    const raw = clean(cell('amount')?.textContent);
    const value = parseRange(raw);
    const name = mainText(cell('creditor')) || 'Unnamed creditor';
    if (!value) {
      if (raw && raw !== '--') problems.push(`${name.slice(0, 60)} | ${raw}`);
      continue;
    }
    rows.push({
      kind: 'liability', name, assetType: mainText(cell('type')) || null, category: 'Liability',
      owner: parseOwner(cell('debtor')?.textContent), ticker: null, valueMin: value.min, valueMax: value.max,
    });
  }
  return { rows, problems };
}
