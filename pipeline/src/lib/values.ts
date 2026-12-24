import { TICKER_RENAMES } from './ticker-renames.ts';

export type Range = { min: number; max: number | null };
export type Owner = 'self' | 'spouse' | 'joint' | 'dependent';

export const clean = (value: string | null | undefined) => (value ?? '').replace(/[\0\s]+/g, ' ').trim();

/** Repairs capitals lost in the House's small-caps font: "ENERgY", "schlumberger N.V.". */
export const tidyCase = (name: string) =>
  name.replace(/\b[A-Z]*[a-z][A-Z]*\b/g, (word) => (word.replace(/[a-z]/, '').length >= 3 ? word.toUpperCase() : word)).replace(/^[a-z](?=[a-z]{2})/, (letter) => letter.toUpperCase());

const dollars = (value: string) => Math.trunc(Number(value.replace(/[$,]/g, '')));

/**
 * Reads the amount brackets used on both chambers' forms:
 *   "$1,001 - $15,000"        -> 1001..15000
 *   "Over $50,000,000"        -> 50000001..open
 *   "None (or less than $1,001)" -> 0..1000
 * Returns null when the form gives no usable value ("Undetermined", "--").
 */
export function parseRange(raw: string): Range | null {
  const text = clean(raw);
  const pair = text.match(/\$\s*([\d,]+(?:\.\d+)?)\s*[-–]\s*\$\s*([\d,]+(?:\.\d+)?)/);
  if (pair) {
    const [min, max] = [dollars(pair[1]!), dollars(pair[2]!)];
    return max >= min ? { min, max } : null;
  }
  const over = text.match(/over\s*\$\s*([\d,]+)/i);
  if (over) return { min: dollars(over[1]!) + 1, max: null };
  const less = text.match(/less than\s*\$\s*([\d,]+)/i);
  if (less) return { min: 0, max: dollars(less[1]!) - 1 };
  if (/^none\b/i.test(text)) return { min: 0, max: 0 };
  const single = text.match(/^\$\s*([\d,]*(?:\.\d+)?)$/);
  if (single?.[1]) return { min: dollars(single[1]!), max: dollars(single[1]!) };
  return null;
}

/** 'M/D/YYYY' -> 'YYYY-MM-DD', rejecting dates that do not exist (2/30/2024). */
export function parseDate(raw: string): string | null {
  const match = clean(raw).match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (!match) return null;
  const [month, day, year] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
  return date.toISOString().slice(0, 10);
}

export const addDays = (iso: string, days: number) =>
  new Date(Date.parse(`${iso}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

export const daysBetween = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000);

/**
 * Filers sometimes type an impossible transaction date (year 3031, or a trade
 * dated after the report that discloses it). Keep the month and day, and take
 * the year from the closest earlier anchor. The row is flagged as corrected.
 */
export function repairTradeDate(traded: string | null, anchors: (string | null)[]): { date: string; corrected: boolean } | null {
  const anchor = anchors.find((value): value is string => !!value && value >= '2008-01-01' && value <= addDays(new Date().toISOString().slice(0, 10), 2));
  if (!anchor) return traded && traded >= '2008-01-01' ? { date: traded, corrected: false } : null;
  if (traded && traded <= anchor && daysBetween(traded, anchor) <= 365 * 6) return { date: traded, corrected: false };
  if (!traded) return { date: anchor, corrected: true };
  const year = Number(anchor.slice(0, 4));
  for (const candidate of [year, year - 1]) {
    const date = parseDate(`${traded.slice(5, 7)}/${traded.slice(8, 10)}/${candidate}`);
    if (date && date <= anchor) return { date, corrected: true };
  }
  return { date: anchor, corrected: true };
}

/** Normalises share-class punctuation and follows renames (FB -> META). */
export function normalizeTicker(raw: string | null | undefined): string | null {
  const text = clean(raw).toUpperCase().replace(/^\$/, '').replace(/[/\-\s]+/g, '.');
  if (!/^[A-Z][A-Z0-9]{0,5}(\.[A-Z0-9]{1,3})?$/.test(text) || text === 'N.A' || text === 'NA') return null;
  return TICKER_RENAMES[text] ?? text;
}

export function parseOwner(raw: string | null | undefined): Owner {
  const text = clean(raw).toUpperCase();
  if (text === 'SP' || text.startsWith('SPOUSE')) return 'spouse';
  if (text === 'JT' || text.startsWith('JOINT')) return 'joint';
  if (text === 'DC' || text.startsWith('DEPENDENT') || text.startsWith('CHILD')) return 'dependent';
  return 'self';
}
