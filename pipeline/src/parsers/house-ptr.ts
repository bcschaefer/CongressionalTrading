import { addDays, clean, normalizeTicker, parseDate, parseOwner, parseRange, repairTradeDate, tidyCase } from '../lib/values.ts';
import { joinWords, readLines, wordsBetween, type Line } from './pdf.ts';
import type { Parsed, Transaction } from './types.ts';

type Columns = { asset: number; type: number; date: number; notified: number; amount: number; gains: number };

/** Finds the table header ("ID Owner Asset Transaction Date ...") and its column positions. */
function readHeader(line: Line): Omit<Columns, 'asset'> | null {
  const at = (pattern: RegExp) => line.words.find((word) => pattern.test(word.text))?.x;
  const type = at(/^transaction/i);
  const notified = at(/^notification/i);
  const amount = at(/^amount/i);
  if (type === undefined || notified === undefined || amount === undefined) return null;
  const date = at(/^date$/i) ?? (type + notified) / 2;
  return { type, date, notified, amount, gains: at(/^cap\./i) ?? amount + 78 };
}

// Row details printed under each asset: "Filing Status: New", "Subholding Of: ...".
// Newer PDFs render small capitals as NUL bytes, so the label survives only as
// its initials: "F\0\0\0 S\0\0\0: New".
const SMALL_CAPS_LABEL = /^\s*([A-Z])\0+(?:\s*([A-Z])\0*)?\s*:/;
const PLAIN_LABEL = /^(filing status|subholding of|description|location|comments?)\s*:/i;

function readLabel(line: Line): { key: string; value: string } | null {
  const value = () => clean(line.text.slice(line.text.indexOf(':') + 1));
  const small = line.raw.match(SMALL_CAPS_LABEL);
  if (small) return { key: `${small[1]}${small[2] ?? ''}`, value: value() };
  const plain = line.text.match(PLAIN_LABEL);
  if (plain) {
    const keys: Record<string, string> = { f: 'FS', s: 'SO', d: 'D', l: 'L', c: 'C' };
    return { key: keys[plain[1]![0]!.toLowerCase()]!, value: value() };
  }
  return null;
}

const isEndOfTable = (line: Line) =>
  /^\* ?for the complete list/i.test(line.text) ||
  /^(asset class details|initial public|investment vehicle|certification)/i.test(line.text) ||
  // The same headings in small capitals: "I\0\0 V\0\0 D\0\0", "C\0\0 S\0\0".
  (line.words[0]!.x < 30 && /^[A-Z]\0{4,}/.test(line.raw));

const isPageFurniture = (line: Line) => /^filing id #/i.test(line.text) || /^(type|date|gains ?>|\$200\?)( |$)/i.test(line.text);

const SIDES = { P: 'buy', S: 'sell', E: 'exchange' } as const;

/** Parses an electronically filed House Periodic Transaction Report. */
export async function parseHousePtr(pdf: Uint8Array, filedOn: string | null): Promise<Parsed<Transaction>> {
  const lines = await readLines(pdf);
  let columns: Omit<Columns, 'asset'> | null = null;
  let headerY = -Infinity;
  let open = false;

  type Draft = { line: Line; columns: Omit<Columns, 'asset'>; code: string; partial: boolean; left: Line[]; amount: string[]; details: Record<string, string> };
  const drafts: Draft[] = [];
  const unreadable: string[] = [];
  let lastLabel: string | null = null;

  for (const line of lines) {
    const header = readHeader(line);
    if (header) {
      columns = header;
      headerY = line.y;
      open = true;
      continue;
    }
    if (!columns || !open) continue;
    if (line.y - headerY < 26 && isPageFurniture(line)) continue;
    if (/^filing id #/i.test(line.text)) continue;
    if (isEndOfTable(line)) {
      open = false;
      continue;
    }

    // A row starts wherever the type column holds P, S or E next to a date.
    const typeText = joinWords(wordsBetween(line, columns.type - 6, columns.date - 6));
    const hasDate = /\d{1,2}\/\d{1,2}\/\d{4}/.test(joinWords(wordsBetween(line, columns.date - 6, columns.amount - 6)));
    let type = typeText.match(/^([PSE])(?:\s*\((partial)\))?/i);
    if (!type && hasDate) {
      // Long names can swallow the next column: "JP Morgan Chase (JPM) [ST] P".
      const last = line.words.filter((word) => word.x < columns!.type - 6).at(-1);
      type = last?.text.match(/(?<=[\])]\s)([PSE])(?:\s*\((partial)\))?$/) ?? null;
      if (last && type) last.text = last.text.slice(0, type.index).trim();
      else if (/[$]/.test(line.text)) unreadable.push(line.text.slice(0, 160));
    }
    if (type && hasDate) {
      drafts.push({
        line,
        columns,
        code: type[1]!.toUpperCase(),
        partial: !!type[2],
        left: [line],
        amount: [joinWords(wordsBetween(line, columns.amount - 6, columns.gains - 4))],
        details: {},
      });
      lastLabel = null;
      continue;
    }

    const draft = drafts.at(-1);
    if (!draft) continue;
    if (/^\(partial\)/i.test(typeText)) draft.partial = true;
    const label = readLabel(line);
    if (label) {
      draft.details[label.key] = label.value;
      lastLabel = label.key;
      continue;
    }
    const amountText = joinWords(wordsBetween(line, columns.amount - 6, columns.gains - 4));
    if (amountText && /[$\d]/.test(amountText) && !lastLabel) draft.amount.push(amountText);
    if (lastLabel) draft.details[lastLabel] = clean(`${draft.details[lastLabel]} ${line.text}`);
    else draft.left.push(line);
  }

  const rows: Transaction[] = [];
  const problems: string[] = [...unreadable];
  for (const draft of drafts) {
    const leftWords = draft.left.map((line) => line.words.filter((word) => word.x < draft.columns.type - 6));
    let owner = '';
    const name = clean(
      leftWords
        .map((words) => joinWords(words.filter((word) => {
          if (/^(SP|JT|DC)$/.test(word.text) && !owner) {
            owner = word.text;
            return false;
          }
          return true;
        })))
        .join(' ')
    ).replace(/^\d{8,12}\s+/, ''); // amended rows start with a transaction ID
    // Older PDFs glue the owner code to the asset name.
    const glued = !owner ? name.match(/^(SP|JT|DC)\s+(?=\S)/) : null;
    if (glued) owner = glued[1]!;
    const fullName = glued ? name.slice(glued[0].length) : name;

    const typeCode = fullName.match(/\[([A-Za-z0-9]{2})\]/)?.[1]?.toUpperCase() ?? null;
    const withoutType = clean(fullName.replace(/\[[A-Za-z0-9]{2}\]/, ' '));
    // The ticker is the last parenthesised symbol: "Alphabet Inc. (Class A) (GOOGL)".
    const reported = [...withoutType.matchAll(/\(([A-Za-z][A-Za-z0-9./-]{0,7})\)/g)].map((match) => match[1]!).at(-1) ?? null;
    const isSecurity = !typeCode || !['GS', 'CS', 'RP', 'HN', 'AB', 'OI', 'BA', 'PS', 'DB', '5C', '5F', '5P'].includes(typeCode);
    const crypto = typeCode === 'CT' ? (reported ?? withoutType.match(/^([A-Za-z]{2,6})$/)?.[1] ?? null) : null;
    const ticker = isSecurity ? normalizeTicker(crypto ?? looksLikeTicker(reported)) : null;

    const dates = [...joinWords(wordsBetween(draft.line, draft.columns.date - 6, draft.columns.amount - 6)).matchAll(/\d{1,2}\/\d{1,2}\/\d{4}/g)].map((match) => parseDate(match[0]));
    const notified = dates[1] && (!filedOn || dates[1] <= addDays(filedOn, 1)) && dates[1] >= '2008-01-01' ? dates[1] : null;
    const traded = repairTradeDate(dates[0] ?? null, [notified, filedOn]);
    const amount = parseRange(draft.amount.join(' '));
    const describe = `${fullName.slice(0, 60)} | ${draft.code} | ${draft.amount.join(' ')}`;
    if (!traded || !amount || !fullName) {
      problems.push(describe);
      continue;
    }

    const status = (draft.details.FS ?? '').toLowerCase();
    const comment = [draft.details.D, draft.details.C].filter(Boolean).join(' ');
    rows.push({
      owner: parseOwner(owner),
      assetName: tidyCase(clean(ticker && reported ? withoutType.replace(`(${reported})`, ' ') : withoutType) || fullName),
      assetType: typeCode,
      tickerReported: crypto ?? (ticker ? reported : null),
      ticker,
      side: SIDES[draft.code as keyof typeof SIDES],
      isPartial: draft.partial,
      tradedOn: traded.date,
      dateCorrected: traded.corrected,
      notifiedOn: notified,
      amountMin: amount.min,
      amountMax: amount.max,
      comment: comment || null,
      rowStatus: status.startsWith('amend') ? 'amended' : status.startsWith('delet') ? 'deleted' : 'new',
    });
  }
  return { rows, problems };
}

/**
 * 2012-2016 PDFs swap the case of some letters ("slB" for SLB), so case alone
 * cannot separate symbols from words. Reject ordinary words instead.
 */
function looksLikeTicker(value: string | null): string | null {
  if (!value) return null;
  if (/^(the|new|old|partial|cash|call|put|class|inc|llc|lp|ltd|usa|ira|adr|etf|reit|roth|trust|fund|bond|stock|common|formerly|exchange)$/i.test(value)) return null;
  return value;
}
