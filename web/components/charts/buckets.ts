import type { MonthFlow, Range } from '@ct/api/contract';
import { addRange } from '@/lib/format';

export type Bucket = Omit<MonthFlow, 'month'> & { start: Date; end: Date; label: string };
type Unit = 'month' | 'quarter' | 'year';
const NOTHING: Range = { min: 0, max: 0 };

const startOf = (date: Date, unit: Unit) => {
  const month = unit === 'year' ? 0 : unit === 'quarter' ? Math.floor(date.getUTCMonth() / 3) * 3 : date.getUTCMonth();
  return new Date(Date.UTC(date.getUTCFullYear(), month, 1));
};
const next = (date: Date, unit: Unit) => new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + { month: 1, quarter: 3, year: 12 }[unit], 1));
const name = (date: Date, unit: Unit) =>
  unit === 'year' ? `${date.getUTCFullYear()}` : unit === 'quarter' ? `Q${date.getUTCMonth() / 3 + 1} ${date.getUTCFullYear()}`
    : date.toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });

/**
 * Adds months up until each bar has at least 5 pixels, and includes empty
 * periods so that a quiet year looks quiet instead of disappearing.
 */
export function toBuckets(months: MonthFlow[], domain: [Date, Date], width: number): { unit: Unit; buckets: Bucket[] } {
  const span = (domain[1].getTime() - domain[0].getTime()) / (365.25 * 86_400_000);
  const unit: Unit = width / (span * 12) >= 5 ? 'month' : width / (span * 4) >= 5 ? 'quarter' : 'year';
  const buckets: Bucket[] = [];
  for (let start = startOf(domain[0], unit); start <= domain[1]; start = next(start, unit)) {
    buckets.push({ start, end: next(start, unit), label: name(start, unit), buys: 0, sells: 0, buyValue: NOTHING, sellValue: NOTHING });
  }
  const byStart = new Map(buckets.map((bucket) => [bucket.start.getTime(), bucket]));
  for (const month of months) {
    const bucket = byStart.get(startOf(new Date(month.month), unit).getTime());
    if (!bucket) continue;
    bucket.buys += month.buys;
    bucket.sells += month.sells;
    bucket.buyValue = addRange(bucket.buyValue, month.buyValue);
    bucket.sellValue = addRange(bucket.sellValue, month.sellValue);
  }
  return { unit, buckets };
}

/** The list of trades behind a bar. */
export const tradesIn = (bucket: Bucket, filter: Record<string, string> = {}) =>
  `/trades?${new URLSearchParams({ ...filter, from: bucket.start.toISOString().slice(0, 10), to: new Date(bucket.end.getTime() - 86_400_000).toISOString().slice(0, 10) })}`;
