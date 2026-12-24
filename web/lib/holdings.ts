import type { Holding, Range } from '@ct/api/contract';
import { addRange, middle } from './format';

export type Line = {
  name: string;
  ticker: string | null;
  owners: Holding['owner'][];
  value: Range;
  /** The middle of each lot's range, added up. */
  middle: number;
  trades: number;
  /** Compared with the report for the year before. Null when nothing changed, or when it cannot be known. */
  change: { was: Range } | 'new' | null;
};
/** `estimate` adds up the middle of each range, as the net worth estimate does. */
export type Kind = { name: string; debt: boolean; estimate: number; openEnded: boolean; lines: Line[] };

/** "Broadcom Inc. - Common Stock (AVGO)" and "AVGO - Broadcom Inc." both become "Broadcom Inc." */
export function shortName(name: string, ticker: string | null): string {
  const short = name
    .replace(/\s*\([A-Z][A-Z0-9.-]{0,7}\)\s*$/, '')
    .replace(ticker ? new RegExp(`^${ticker.replace('.', '\\W?')}\\s*[-–]\\s*`, 'i') : /^$/, '')
    .replace(/[\s,–-]*\b(common|ordinary|capital) (stock|shares?)\b[\s,.]*$/i, '')
    .replace(/[\s,–-]+$/, '');
  return short || name;
}

/** Listed after the kinds that say something. */
const UNKNOWN = 'Type not stated';
const words = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const firstWord = (name: string) => words(name).replace(/^the /, '').split(' ')[0]!;
const bySize = (a: Line, b: Line) => b.middle - a.middle || a.name.localeCompare(b.name);

/** One line per asset. The same share is often listed several times, once for each account. */
function combine(holdings: Holding[]) {
  const lines = new Map<string, Line & { kind: string; debt: boolean }>();
  for (const item of holdings) {
    const debt = item.kind === 'liability';
    const kind = debt ? 'Debts' : item.category;
    const name = shortName(item.name, item.ticker);
    const key = `${kind}/${item.ticker ?? words(name)}`;
    const line = lines.get(key);
    if (!line) lines.set(key, { name, ticker: item.ticker, owners: [item.owner], value: item.value, middle: middle(item.value), trades: item.trades, change: null, kind, debt });
    else {
      line.value = addRange(line.value, item.value);
      line.middle += middle(item.value);
      if (!line.owners.includes(item.owner)) line.owners.push(item.owner);
      if (name.length < line.name.length) line.name = name;
    }
  }
  return lines;
}

/**
 * Groups a report by kind of asset, largest first, and compares it with the
 * report for the year before. Names are typed differently from year to year, so
 * "new" and "gone" are only said of tickers, and only if nothing in the other
 * report starts with the same word.
 */
export function readHoldings(current: Holding[], before: Holding[] | null) {
  const worth = (item: Holding) => item.value.max !== 0;
  const lines = combine(current.filter(worth));
  const old = combine((before ?? []).filter(worth));
  const starts = (all: Iterable<Line>) => new Set([...all].map((line) => firstWord(line.name)));
  const [startsNow, startsBefore] = [starts(combine(current).values()), starts(combine(before ?? []).values())];
  const tickers = (all: Holding[]) => new Set(all.map((item) => item.ticker));
  const [tickersNow, tickersBefore] = [tickers(current), tickers(before ?? [])];

  const kinds = new Map<string, Kind>();
  for (const [key, { kind, debt, ...line }] of lines) {
    const earlier = old.get(key);
    if (earlier && (earlier.value.min !== line.value.min || earlier.value.max !== line.value.max)) line.change = { was: earlier.value };
    if (before?.length && line.ticker && !tickersBefore.has(line.ticker) && !startsBefore.has(firstWord(line.name))) line.change = 'new';
    const entry = kinds.get(kind) ?? { name: kind, debt, estimate: 0, openEnded: false, lines: [] };
    entry.estimate += line.middle;
    entry.openEnded ||= line.value.max === null;
    entry.lines.push(line);
    kinds.set(kind, entry);
  }
  for (const kind of kinds.values()) kind.lines.sort(bySize);
  const sorted = [...kinds.values()].sort((a, b) => Number(a.debt) - Number(b.debt) || Number(a.name === UNKNOWN) - Number(b.name === UNKNOWN) || b.estimate - a.estimate);
  // From single items, because a combined line can have more than one owner.
  const assets = current.filter((item) => item.kind === 'asset');
  const total = (items: Holding[]) => items.reduce((sum, item) => sum + middle(item.value), 0);
  return {
    kinds: sorted,
    assets: total(assets),
    debts: total(current.filter((item) => item.kind === 'liability')),
    spouse: total(assets.filter((item) => item.owner === 'spouse')),
    added: sorted.flatMap((kind) => kind.lines).filter((line) => line.change === 'new'),
    gone: [...old.values()].filter((line) => line.ticker && !tickersNow.has(line.ticker) && !startsNow.has(firstWord(line.name))).sort(bySize) as Line[],
    withoutValue: current.length - current.filter(worth).length,
  };
}
