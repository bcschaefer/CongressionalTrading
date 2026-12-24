'use client';

import { max } from 'd3-array';
import { scaleLinear, scaleUtc } from 'd3-scale';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import type { MonthFlow, Range } from '@ct/api/contract';
import { count, formatRange, money } from '@/lib/format';
import { toBuckets, tradesIn, type Bucket } from './buckets';
import { Figure, Segmented, Tooltip, useCursor, useWidth } from './frame';

export type Measure = 'count' | 'value';
export const LEGEND = [{ label: 'Purchases, above the line', tone: 'buy' }, { label: 'Sales, below the line', tone: 'sell' }];
export const VALUE_NOTE = 'Solid: lowest possible value. Pale: highest.';
export const RIGHT = 52;

const exactly = (value: number): Range => ({ min: value, max: value });
export const pick = (bucket: Bucket, side: 'buy' | 'sell', measure: Measure): Range =>
  measure === 'count' ? exactly(side === 'buy' ? bucket.buys : bucket.sells) : side === 'buy' ? bucket.buyValue : bucket.sellValue;
export const show = (range: Range, measure: Measure) => (measure === 'count' ? count(range.min) : range.min || range.max ? formatRange(range) : '$0');
const top = (range: Range) => range.max ?? range.min;

export function MeasureSwitch({ value, onChange }: { value: Measure; onChange: (value: Measure) => void }) {
  return <Segmented label="Measure" value={value} onChange={onChange} options={[{ value: 'count', label: 'Number of trades' }, { value: 'value', label: 'Disclosed value' }]} />;
}

/** Purchases rise above the line, sales hang below it, on one shared scale. */
export function FlowBars({ buckets, x, y: from, height, width, measure, active }: { buckets: Bucket[]; x: (date: Date) => number; y: number; height: number; width: number; measure: Measure; active: number | null }) {
  const up = max(buckets, (bucket) => top(pick(bucket, 'buy', measure))) ?? 0;
  const down = max(buckets, (bucket) => top(pick(bucket, 'sell', measure))) ?? 0;
  const y = scaleLinear([-(down || up / 8 || 1), up || down / 8 || 1], [from + height, from]);
  const ticks = y.ticks(height < 160 ? 3 : 5).filter((tick) => measure === 'value' || Number.isInteger(tick));
  const zero = y(0);
  return (
    <g>
      {ticks.map((tick) => (
        <g key={tick}>
          <line className={tick === 0 ? 'axis' : 'grid'} x1={0} x2={width} y1={y(tick)} y2={y(tick)} />
          <text className="tick" x={width + 8} y={y(tick)} dy="0.32em">{measure === 'count' ? count(Math.abs(tick)) : money(Math.abs(tick))}</text>
        </g>
      ))}
      {buckets.map((bucket, index) => {
        const slot = x(bucket.end) - x(bucket.start);
        const thickness = Math.min(24, Math.max(1.5, slot - 2));
        const left = x(bucket.start) + (slot - thickness) / 2;
        const buy = pick(bucket, 'buy', measure);
        const sell = pick(bucket, 'sell', measure);
        const bar = (value: number, tone: string, sign: 1 | -1) => {
          if (value <= 0) return null;
          const size = Math.max(1.5, Math.abs(y(sign * value) - zero) - 1);
          return <rect className={tone} x={left} width={thickness} y={sign > 0 ? zero - 1 - size : zero + 1} height={size} />;
        };
        return (
          <g key={bucket.label} className={active !== null && active !== index ? 'dim' : undefined}>
            {measure === 'value' && bar(top(buy), 'buy-pale', 1)}
            {measure === 'value' && bar(top(sell), 'sell-pale', -1)}
            {bar(buy.min, 'buy', 1)}
            {bar(sell.min, 'sell', -1)}
          </g>
        );
      })}
    </g>
  );
}

export function TimeAxis({ x, y, width }: { x: ReturnType<typeof scaleUtc<number>>; y: number; width: number }) {
  const [from, to] = x.domain() as [Date, Date];
  const years = to.getUTCFullYear() - from.getUTCFullYear();
  // Long spans get plain years; d3 would mix "2023" with "April" and "July".
  const step = Math.ceil(years / Math.max(1, Math.floor(width / 56)));
  const ticks = years > 2
    ? Array.from({ length: years + 1 }, (_, index) => from.getUTCFullYear() + index).filter((year) => (to.getUTCFullYear() - year) % step === 0).map((year) => new Date(Date.UTC(year, 0, 1))).filter((tick) => tick >= from)
    : x.ticks(Math.max(3, Math.floor(width / 110)));
  const short = to.getTime() - from.getTime() < 200 * 86_400_000;
  const format = short ? (tick: Date) => tick.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' }) : x.tickFormat();
  return ticks.map((tick) => {
    const at = x(tick);
    return at > width - 14 ? null : <text key={tick.getTime()} className="tick" x={at} y={y} textAnchor={at < 14 ? 'start' : 'middle'}>{format(tick)}</text>;
  });
}

export const flowTable = (unit: string, buckets: Bucket[]) => ({
  columns: [unit[0]!.toUpperCase() + unit.slice(1), 'Purchases', 'Sales', 'Value bought', 'Value sold'],
  rows: buckets.toReversed().map((bucket) => [bucket.label, count(bucket.buys), count(bucket.sells), show(bucket.buyValue, 'value'), show(bucket.sellValue, 'value')]),
});

/** This helps a reader see whether Congress as a whole traded unusually much, and in which direction. */
export function FlowChart({ months, title, note, today, filter }: { months: MonthFlow[]; title: string; note?: string; today: string; filter?: Record<string, string> }) {
  const router = useRouter();
  const [ref, outer] = useWidth(1040);
  const [measure, setMeasure] = useState<Measure>('count');
  const width = outer - RIGHT;
  const height = 280;
  const last = new Date(today);
  const { unit, buckets } = toBuckets(months, [new Date(months[0]?.month ?? today), last], width);
  const x = scaleUtc([buckets[0]!.start, buckets.at(-1)!.end], [0, width]);
  const { active, handlers } = useCursor(buckets.length, (at) => Math.max(0, buckets.findLastIndex((bucket) => x(bucket.start) <= at)), (index) => router.push(tradesIn(buckets[index]!, filter)));
  const selected = active === null ? null : buckets[active]!;
  return (
    <Figure title={title} note={note} legend={LEGEND} controls={<MeasureSwitch value={measure} onChange={setMeasure} />} table={flowTable(unit, buckets)}>
      <div className="plot" ref={ref}>
        <svg width={outer} height={height} role="img" aria-label={`${title}, by ${unit}. Use the arrow keys to read each ${unit}, and Enter to list its trades.`} {...handlers}>
          <FlowBars buckets={buckets} x={x} y={8} height={height - 38} width={width} measure={measure} active={active} />
          <TimeAxis x={x} y={height - 6} width={width} />
        </svg>
        {selected && (
          <Tooltip x={(x(selected.start) + x(selected.end)) / 2} width={outer} title={selected.label} hint="Select to list these trades" rows={[
            { value: show(pick(selected, 'buy', measure), measure), label: 'bought', tone: 'buy' },
            { value: show(pick(selected, 'sell', measure), measure), label: 'sold', tone: 'sell' },
          ]} />
        )}
      </div>
      {measure === 'value' && <p className="fine">{VALUE_NOTE}</p>}
    </Figure>
  );
}
