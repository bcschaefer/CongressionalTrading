'use client';

import { max, min } from 'd3-array';
import { scaleLinear } from 'd3-scale';
import { line } from 'd3-shape';
import { useRouter } from 'next/navigation';
import type { NetWorthYear } from '@ct/api/contract';
import { money } from '@/lib/format';
import { Figure, Tooltip, useCursor, useWidth } from './frame';

const RIGHT = 60;
const HEIGHT = 260;

/** This helps a reader see whether a member's wealth changed while in office. */
export function WorthChart({ years, emptyYears, member, selected }: { years: NetWorthYear[]; emptyYears: number[]; member: string; selected?: number }) {
  const router = useRouter();
  const [ref, outer] = useWidth(1040);
  const width = outer - RIGHT;
  const first = years[0]!.year;
  const latest = years.at(-1)!;
  const nothingSince = emptyYears.findLast((year) => year > latest.year);
  const slots = Array.from({ length: latest.year - first + 1 }, (_, index) => ({ year: first + index, data: years.find((entry) => entry.year === first + index) }));
  const y = scaleLinear([Math.min(0, min(years, (entry) => entry.estimate.net)!), Math.max(1000, max(years, (entry) => entry.estimate.net)!)], [HEIGHT - 30, 24]).nice(5);
  // One or two years should not be stretched across the page.
  const slot = Math.min(130, width / slots.length);
  const center = (index: number) => slot * (index + 0.5);
  const { active, handlers } = useCursor(slots.length, (at) => Math.max(0, Math.min(slots.length - 1, Math.floor(at / slot))), (index) => {
    if (slots[index]!.data) router.push(`/members/${member}?year=${slots[index]!.year}#holdings`);
  });
  const hovered = active === null ? null : slots[active]!;
  const every = Math.ceil(slots.length / Math.max(1, Math.floor((slot * slots.length) / 48)));
  // A year without a readable report leaves a gap instead of an invented value.
  const path = line<(typeof slots)[number]>((_, index) => center(index), ({ data }) => y(data!.estimate.net)).defined(({ data }) => Boolean(data))(slots);
  return (
    <Figure
      title="Estimated net worth"
      note={<>About <strong>{money(latest.estimate.net)}</strong> reported for {latest.year}: {money(latest.estimate.assets)} in assets{latest.estimate.debts > 0 && <> minus {money(latest.estimate.debts)} in debts</>}.{nothingSince && ` The newest report, for ${nothingSince}, lists no asset or debt with a value.`}</>}
      table={{
        columns: ['Year', 'Assets', 'Debts', 'Net worth', 'Lowest possible', 'Highest possible'],
        rows: years.toReversed().map(({ year, estimate, lowest, highest, openEnded }) => [year, money(estimate.assets), money(estimate.debts), money(estimate.net), money(lowest), openEnded ? `over ${money(highest)}` : money(highest)]),
      }}
    >
      <div className="plot" ref={ref}>
        <svg width={outer} height={HEIGHT} role="img" aria-label="Estimated net worth for each year. Use the arrow keys to read each year, and Enter to see what was owned." {...handlers}>
          {y.ticks(5).map((tick) => (
            <g key={tick}>
              <line className={tick === 0 ? 'axis' : 'grid'} x1={0} x2={width} y1={y(tick)} y2={y(tick)} />
              <text className="tick" x={width + 8} y={y(tick)} dy="0.32em">{money(tick)}</text>
            </g>
          ))}
          {hovered && <line className="reference" x1={center(active!)} x2={center(active!)} y1={12} y2={HEIGHT - 30} />}
          {path && <path className="worth-line" d={path} />}
          {slots.map(({ year, data }, index) => (
            <g key={year}>
              {data && <rect className={`worth-mark${year === selected ? ' chosen' : ''}`} x={center(index) - 4} y={y(data.estimate.net) - 4} width={8} height={8} />}
              {(slots.length - 1 - index) % every === 0 && <text className={`tick${year === selected ? ' chosen' : ''}`} x={center(index)} y={HEIGHT - 6} textAnchor="middle">{year}</text>}
            </g>
          ))}
        </svg>
        {hovered && (
          <Tooltip x={center(active!)} width={outer} title={`Reported for ${hovered.year}`} hint={hovered.data && 'Click to see what was owned'} rows={hovered.data ? [
            { value: money(hovered.data.estimate.net), label: 'estimated net worth' },
            { value: money(hovered.data.estimate.assets), label: 'assets' },
            { value: money(hovered.data.estimate.debts), label: 'debts' },
            { value: `${money(hovered.data.lowest)} to ${hovered.data.openEnded ? 'over ' : ''}${money(hovered.data.highest)}`, label: 'possible' },
          ] : [{ value: emptyYears.includes(hovered.year) ? 'Nothing listed with a value' : 'No readable report', label: '' }]} />
        )}
      </div>
      <p className="fine">Reports give each item as a range, such as $1,001 to $15,000. This adds up the middle of each range, assets minus debts. The true figure for {latest.year} lies between <span className="nowrap">{money(latest.lowest)}</span> and <span className="nowrap">{latest.openEnded && 'more than '}{money(latest.highest)}</span>. Homes and government pensions are usually not listed, but mortgages on homes are, so the estimate can be too low.{years.some((entry) => entry.openEnded) && ' Items reported only as “over” an amount count at that amount, so some years may be too low.'}</p>
    </Figure>
  );
}
