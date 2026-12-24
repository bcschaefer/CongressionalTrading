import Link from 'next/link';
import type { Report } from '@ct/api/contract';
import { count, formatDate, formatRange, plural, seat } from '@/lib/format';

/** The newest reports, one row each, so that a report with 300 trades takes no more room than one with a single trade. */
export function FilingTable({ reports }: { reports: Report[] }) {
  return (
    <table className="stack">
      <thead>
        <tr>
          <th scope="col">Filed</th>
          <th scope="col">Member</th>
          <th scope="col">Trades</th>
          <th scope="col">Purchases</th>
          <th scope="col">Sales</th>
          <th scope="col">Longest wait</th>
        </tr>
      </thead>
      <tbody>
        {reports.map(({ id, member, filedOn, sourceUrl, summary, assets }) => (
          <tr key={id}>
            <td data-label="Filed" className="nowrap"><a href={sourceUrl} target="_blank" rel="noreferrer">{formatDate(filedOn)}</a></td>
            <td data-label="Member"><Link href={`/members/${member.id}`}>{member.name}</Link> <small className="inline">{seat(member)}</small></td>
            <td data-label="Trades"><Link href={`/trades?report=${encodeURIComponent(id)}`}>{plural(summary.trades, 'trade')}</Link><small>{assets.slice(0, 3).join(', ')}{assets.length > 3 && ' and others'}</small></td>
            <td data-label="Purchases" className="nowrap">{summary.buys ? <><span className="action buy"><i className="swatch buy" />{count(summary.buys)} bought</span><small>{formatRange(summary.buyValue)}</small></> : 'none'}</td>
            <td data-label="Sales" className="nowrap">{summary.sells ? <><span className="action sell"><i className="swatch sell" />{count(summary.sells)} sold</span><small>{formatRange(summary.sellValue)}</small></> : 'none'}</td>
            <td data-label="Longest wait">{summary.longestDays === null ? 'unknown' : plural(summary.longestDays, 'day')}{summary.late > 0 && <small className="is-late">{summary.late === summary.trades ? 'all' : `${count(summary.late)} of ${count(summary.trades)}`} late</small>}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
