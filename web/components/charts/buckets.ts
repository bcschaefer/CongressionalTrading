import type { MonthFlow, Range } from '@ct/api/contract';
import { addRange, formatDate } from '@/lib/format';

export type Bucket = Omit<MonthFlow, 'month'> & { start: Date; end: Date; label: string };
type Unit = 'day' | 'week' | 'month' | 'quarter' | 'year';
const DAY = 86_400_000;
const NOTHING: Range = { min: 0, max: 0 };

const startOf = (date: Date, unit: Unit) => {
  // Weeks start on Monday.
  if (unit === 'day' || unit === 'week') return new Date(Math.floor(date.getTime() / DAY) * DAY - (unit === 'week' ? ((date.getUTCDay() + 6) % 7) * DAY : 0));
  const month = unit === 'year' ? 0 : unit === 'quarter' ? Math.floor(date.getUTCMonth() / 3) * 3 : date.getUTCMonth();
  return new Date(Date.UTC(date.getUTCFullYear(), month, 1));
};
const next = (date: Date, unit: Unit) => unit === 'day' || unit === 'week' ? new Date(date.getTime() + (unit === 'week' ? 7 : 1) * DAY) : new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + { month: 1, quarter: 3, year: 12 }[unit], 1));
const name = (date: Date, unit: Unit) =>
  unit === 'day' ? formatDate(date.toISOString()) : unit === 'week' ? `Week of ${formatDate(date.toISOString())}` : unit === 'year' ? `${date.getUTCFullYear()}` : unit === 'quarter' ? `Q${date.getUTCMonth() / 3 + 1} ${date.getUTCFullYear()}`
    : date.toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });

/**
 * Adds months up until each bar has at least 5 pixels, and includes empty
 * periods so that a quiet year looks quiet instead of disappearing. With `exact`,
 * `months` holds single days: short spans get days or weeks, and the first and
 * last bar stop at the chosen dates.
 */
export function toBuckets(months: MonthFlow[], domain: [Date, Date], width: number, exact = false): { unit: Unit; buckets: Bucket[] } {
  const days = (domain[1].getTime() - domain[0].getTime()) / DAY;
  const span = days / 365.25;
  const unit: Unit = exact && width / days >= 9 ? 'day' : exact && width / (days / 7) >= 9 ? 'week' : width / (span * 12) >= 5 ? 'month' : width / (span * 4) >= 5 ? 'quarter' : 'year';
  const buckets: Bucket[] = [];
  for (let start = startOf(domain[0], unit); start <= domain[1]; start = next(start, unit)) {
    const period = { start, end: next(start, unit), label: name(start, unit) };
    if (exact) {
      period.start = new Date(Math.max(start.getTime(), domain[0].getTime()));
      period.end = new Date(Math.min(period.end.getTime(), domain[1].getTime() + DAY));
      if (period.start > start || period.end < next(start, unit)) period.label = [period.start, new Date(period.end.getTime() - DAY)].map((day) => formatDate(day.toISOString())).filter((day, index, both) => both.indexOf(day) === index).join(' to ');
    }
    buckets.push({ ...period, buys: 0, sells: 0, buyValue: NOTHING, sellValue: NOTHING });
  }
  const byStart = new Map(buckets.map((bucket) => [startOf(bucket.start, unit).getTime(), bucket]));
  for (const month of months) {
    const on = new Date(month.month);
    const bucket = byStart.get(startOf(on, unit).getTime());
    if (!bucket || (exact && (on < domain[0] || on > domain[1]))) continue;
    bucket.buys += month.buys;
    bucket.sells += month.sells;
    bucket.buyValue = addRange(bucket.buyValue, month.buyValue);
    bucket.sellValue = addRange(bucket.sellValue, month.sellValue);
  }
  return { unit, buckets };
}

/** The list of trades behind a bar. */
export const tradesIn = (bucket: Bucket, filter: Record<string, string> = {}) =>
  `/trades?${new URLSearchParams({ ...filter, from: bucket.start.toISOString().slice(0, 10), to: new Date(bucket.end.getTime() - DAY).toISOString().slice(0, 10) })}`;
