import Link from 'next/link';
import type { Overlap, Overlaps } from '@ct/api/contract';
import { count, formatDate, formatRange, plural } from '@/lib/format';

const SHOWN = 10;
const OWNERS = { self: 'own account', spouse: 'spouse’s account', joint: 'joint account', dependent: 'child’s account' };

function Fact({ fact, overlap: { trade, earlierTrades } }: { fact: Overlap['facts'][number]; overlap: Overlap }) {
  if (fact === 'late') return <span className="is-late">Disclosed after {plural(trade.daysToDisclose!, 'day')}, late</span>;
  return <span>{fact === 'first' ? `First in a company we list for this industry, after ${count(earlierTrades)} other trades` : `A higher amount than each of ${count(earlierTrades)} earlier trades`}</span>;
}

function Rows({ overlaps }: { overlaps: Overlap[] }) {
  return (
    <table className="stack overlaps">
      <thead><tr><th scope="col">Traded</th><th scope="col">Trade</th><th scope="col">Committee on that day</th><th scope="col">Why it is listed</th></tr></thead>
      <tbody>
        {overlaps.map((overlap) => {
          const { trade, committees, industry, facts } = overlap;
          return (
            <tr key={trade.id}>
              <td data-label="Traded" className="nowrap">{formatDate(trade.tradedOn)}<small><a href={trade.sourceUrl} target="_blank" rel="noreferrer">Original report</a></small></td>
              <td data-label="Trade"><span><i className={`swatch ${trade.side}`} />{trade.side === 'buy' ? 'Bought' : 'Sold'} <Link href={`/stocks/${trade.ticker}`}>{trade.ticker}</Link>, {formatRange(trade.amount)}</span><small>{trade.asset}, {OWNERS[trade.owner]}</small></td>
              <td data-label="Committee"><span>{committees.map((committee) => committee.name).join('; ')}</span><small>{committees.length > 1 ? 'each oversees' : 'oversees'} {industry}</small></td>
              <td data-label="Listed because" className="facts">
                {facts.map((fact) => <Fact key={fact} fact={fact} overlap={overlap} />)}
                {trade.comment && trade.comment.length > 14 && <small>The report says: &ldquo;{trade.comment}&rdquo;</small>}
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

/** This helps a reader see when a member traded in an industry their own committee oversaw. It states facts and draws no conclusion. */
export function CommitteeOverlaps({ data }: { data: Overlaps }) {
  const rest = data.overlaps.slice(SHOWN);
  const report = process.env.REPORT_ERRORS_URL;
  return (
    <section id="committee-work">
      <h2>Trades overlapping with committee work</h2>
      <p className="notice">These overlaps come from public records. They do not show that anyone broke a law or used inside information.</p>
      <p className="intro">{plural(data.inOverseen, 'trade')} reported by this member {data.inOverseen === 1 ? 'was' : 'were'} in an industry their committee oversaw at the time. Listed here {data.total === 1 ? 'is the one' : `are the ${count(data.total)}`} also disclosed late or unusual among their trades. <Link href="/about#committee-work">How trades are chosen</Link>{report && <>. <a href={report}>Report an error</a></>}</p>
      <Rows overlaps={data.overlaps.slice(0, SHOWN)} />
      {rest.length > 0 && <details className="as-table"><summary>Show {count(rest.length)} more</summary><Rows overlaps={rest} /></details>}
      <div className="fine">
        <p>How common such trades are among everyone who has served on the committee since 2012, not counting reports on paper:</p>
        <ul>{data.peers.map((peer) => <li key={peer.committee + peer.industry}>{peer.committee}: {count(peer.traded)} of {count(peer.served)} traded {peer.industry} while serving</li>)}</ul>
      </div>
    </section>
  );
}
