import Link from 'next/link';
import type { WaitGroup, Waits } from '@ct/api/contract';
import { count, plural } from '@/lib/format';

const LABELS = ['Within 30 days', '31 to 45 days', '46 to 90 days, late', '91 days to a year, late', 'Over a year, late', 'Unknown'];
/** Below this, a percentage says more about chance than about the trades. */
const ENOUGH = 10;
const percent = (group: WaitGroup) => Math.round((group.ahead / group.compared) * 100);
const points = (edge: number) => `${edge > 0 ? '+' : edge < 0 ? '−' : ''}${Math.abs(edge).toFixed(1)} points`;

/** This helps a reader see how much was disclosed late, and whether the late trades were unusually good ones. */
export function WaitBar({ title, waits: { total, groups }, member, reports }: { title: string; waits: Waits; member?: string; reports?: number }) {
  const shown = groups.map((group, index) => ({ ...group, label: LABELS[index]!, tone: `wait-${index + 1}` })).filter((group) => group.trades > 0);
  const late = groups.reduce((sum, group) => sum + (group.from !== null && group.from > 45 ? group.trades : 0), 0);
  const href = ({ from, to }: WaitGroup) => `/trades?${new URLSearchParams({ ...(member && { member }), minDays: `${from}`, ...(to !== null && { maxDays: `${to}` }) })}`;
  return (
    <figure className="figure">
      <figcaption>
        <h2>{title}</h2>
        <p>{late ? `${count(late)} of ${plural(total.trades, 'trade')} disclosed late${reports ? `, in ${plural(reports, 'report')}` : ''}.` : 'No late trades.'}</p>
      </figcaption>
      {total.compared >= ENOUGH && <p className="verdict"><strong>{percent(total)}%</strong> of the {count(total.compared)} trades that can be compared were ahead of the S&amp;P 500 after 90 days</p>}
      <div className="wait-bar" aria-hidden="true">{shown.map((group) => <i key={group.label} className={group.tone} style={{ flexGrow: group.trades }} />)}</div>
      <table className="stack waits">
        <thead><tr><th scope="col">Public after</th><th scope="col">Trades</th><th scope="col">Ahead of the market</th><th scope="col">Median against the market</th></tr></thead>
        <tbody>
          {shown.map((group) => (
            <tr key={group.label}>
              <td data-label="Public after"><span><i className={`swatch ${group.tone}`} />{group.label}</span></td>
              <td data-label="Trades">{group.from === null ? count(group.trades) : <Link href={href(group)}>{count(group.trades)}</Link>}</td>
              <td data-label="Ahead">{group.compared >= ENOUGH ? <span className="ahead"><span className="track" aria-hidden="true"><i style={{ width: `${percent(group)}%` }} /></span>{percent(group)}%</span> : <small>too few to compare</small>}</td>
              <td data-label="Median">{group.compared >= ENOUGH && group.edge !== null ? points(group.edge) : ''}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="fine">A sale is ahead if the stock then did worse than the market. The tick marks 50%.</p>
    </figure>
  );
}
