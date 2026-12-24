'use client';

import { bisector, extent } from 'd3-array';
import { scaleLinear, scaleUtc } from 'd3-scale';
import { line } from 'd3-shape';
import { useRouter } from 'next/navigation';
import { useMemo } from 'react';
import type { MonthFlow } from '@ct/api/contract';
import { formatDate, plural } from '@/lib/format';
import { toBuckets, tradesIn } from './buckets';
import { FlowBars, flowTable, LEGEND, TimeAxis } from './flow-chart';
import { Figure, Tooltip, useCursor, useWidth } from './frame';

type Point = { date: Date; close: number };
const dollars = (value: number) => `$${value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const byDate = bisector((point: Point) => point.date);
const RIGHT = 56;

/**
 * This helps a reader see whether members traded around a sharp move in the
 * price. The price is context, so it is drawn plainly and no gain is worked out.
 */
export function PriceChart({ dates, closes, months, ticker, from, today }: { dates: string[]; closes: number[]; months: MonthFlow[]; ticker: string; from: string; today: string }) {
  const router = useRouter();
  const [ref, outer] = useWidth(1040);
  const points = useMemo(() => dates.map((date, index): Point => ({ date: new Date(date), close: closes[index]! })).filter((point) => point.date >= new Date(from)), [dates, closes, from]);
  const width = outer - RIGHT;
  const [priceTop, priceHeight, flowTop, flowHeight] = [26, 150, 218, 120];
  const height = flowTop + flowHeight + 30;
  const { unit, buckets } = toBuckets(months, [new Date(from), new Date(today)], width);
  const x = scaleUtc([buckets[0]!.start, buckets.at(-1)!.end], [0, width]);
  const [low = 0, high = 1] = extent(points, (point) => point.close);
  const y = scaleLinear([low, high], [priceTop + priceHeight, priceTop]).nice(4);
  const path = line<Point>((point) => x(point.date), (point) => y(point.close))(points) ?? '';
  const { active, handlers } = useCursor(buckets.length, (at) => Math.max(0, buckets.findLastIndex((bucket) => x(bucket.start) <= at)), (index) => router.push(tradesIn(buckets[index]!, { ticker })));
  const selected = active === null ? null : buckets[active]!;
  const last = selected && points[byDate.left(points, selected.end) - 1];
  const close = last && last.date >= selected.start ? last : null;
  return (
    <Figure title={`When members traded ${ticker}`} legend={LEGEND} table={flowTable(unit, buckets)}>
      <div className="plot" ref={ref}>
        <svg width={outer} height={height} role="img" aria-label={`Daily closing price of ${ticker}, with purchases and sales by members of Congress per ${unit} underneath. Use the arrow keys to read each ${unit}, and Enter to list its trades.`} {...handlers}>
          {selected && <rect className="shade" x={x(selected.start)} width={x(selected.end) - x(selected.start)} y={priceTop} height={flowTop + flowHeight - priceTop} />}
          <text className="tick strong" x={0} y={12}>Price</text>
          {y.ticks(4).map((tick) => (
            <g key={tick}>
              <line className="grid" x1={0} x2={width} y1={y(tick)} y2={y(tick)} />
              <text className="tick" x={width + 8} y={y(tick)} dy="0.32em">${tick.toLocaleString('en-US')}</text>
            </g>
          ))}
          <path className="line" d={path} />
          <text className="tick strong" x={0} y={flowTop - 12}>Trades per {unit}</text>
          <FlowBars buckets={buckets} x={x} y={flowTop} height={flowHeight} width={width} measure="count" active={active} />
          <TimeAxis x={x} y={height - 6} width={width} />
        </svg>
        {selected && (
          <Tooltip x={(x(selected.start) + x(selected.end)) / 2} width={outer} title={selected.label} hint={selected.buys + selected.sells ? 'Select to list these trades' : undefined} rows={[
            { value: plural(selected.buys, 'purchase'), label: '', tone: 'buy' },
            { value: plural(selected.sells, 'sale'), label: ' ', tone: 'sell' },
            ...(close ? [{ value: dollars(close.close), label: `close, ${formatDate(close.date.toISOString())}` }] : []),
          ]} />
        )}
      </div>
    </Figure>
  );
}
