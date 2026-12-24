'use client';

import { max, min } from 'd3-array';
import { scaleLinear } from 'd3-scale';
import type { NetWorthYear } from '@ct/api/contract';
import { formatRange, money } from '@/lib/format';
import { Figure, Tooltip, useCursor, useWidth } from './frame';

const RIGHT = 60;

/**
 * This helps a reader see whether a member's wealth changed while in office. A
 * band, because the forms only give a lowest and a highest possible value.
 */
export function WorthChart({ years }: { years: NetWorthYear[] }) {
  const [ref, outer] = useWidth(1040);
  const width = outer - RIGHT;
  const height = 260;
  const first = years[0]!.year;
  const slots = Array.from({ length: years.at(-1)!.year - first + 1 }, (_, index) => ({ year: first + index, data: years.find((entry) => entry.year === first + index) }));
  const y = scaleLinear([Math.min(0, min(years, (entry) => entry.net.min)!), Math.max(1000, max(years, (entry) => entry.net.max ?? entry.net.min)!)], [height - 30, 18]).nice(5);
  // One or two years should not become a wall of colour.
  const slot = Math.min(130, width / slots.length);
  const { active, handlers } = useCursor(slots.length, (at) => Math.max(0, Math.min(slots.length - 1, Math.floor(at / slot))));
  const selected = active === null ? null : slots[active]!;
  const every = Math.ceil(slots.length / Math.max(1, Math.floor((slot * slots.length) / 48)));
  return (
    <Figure
      title="Net worth reported each year"
      note="Lowest to highest possible value. Homes and government pensions are not reported."
      table={{ columns: ['Year', 'Assets', 'Debts', 'Net worth'], rows: years.toReversed().map((entry) => [entry.year, formatRange(entry.assets), formatRange(entry.liabilities), formatRange(entry.net)]) }}
    >
      <div className="plot" ref={ref}>
        <svg width={outer} height={height} role="img" aria-label="Lowest and highest possible net worth per year. Use the arrow keys to read each year." {...handlers}>
          {y.ticks(5).map((tick) => (
            <g key={tick}>
              <line className={tick === 0 ? 'axis' : 'grid'} x1={0} x2={width} y1={y(tick)} y2={y(tick)} />
              <text className="tick" x={width + 8} y={y(tick)} dy="0.32em">{money(tick)}</text>
            </g>
          ))}
          {slots.map(({ year, data }, index) => {
            const [left, center] = [slot * index, slot * (index + 0.5)];
            const high = data ? y(data.net.max ?? data.net.min) : 0;
            const low = data ? y(data.net.min) : 0;
            return (
              <g key={year}>
                {data && <rect className={`band${active !== null && active !== index ? ' dim' : ''}`} x={left} width={slot} y={high} height={Math.max(1, low - high)} />}
                {data && <path className="range" d={`M${left},${high}h${slot}M${left},${low}h${slot}`} />}
                {data?.openEnded && <path className="caret" d={`M${center - 4},${high - 5}l4,-5l4,5`} />}
                {(slots.length - 1 - index) % every === 0 && <text className="tick" x={center} y={height - 6} textAnchor="middle">{year}</text>}
              </g>
            );
          })}
        </svg>
        {selected && (
          <Tooltip x={slot * (active! + 0.5)} width={outer} title={`${selected.year}`} rows={selected.data ? [
            { value: formatRange(selected.data.net), label: 'net worth', tone: 'band' },
            { value: formatRange(selected.data.assets), label: 'assets' },
            { value: formatRange(selected.data.liabilities), label: 'debts' },
          ] : [{ value: 'No readable report', label: '' }]} />
        )}
      </div>
      {years.some((entry) => entry.openEnded) && <p className="fine">^ The true top may be higher.</p>}
    </Figure>
  );
}
