import Link from 'next/link';
import type { Trade } from '@ct/api/contract';
import { formatDate, formatRange, plural, seat } from '@/lib/format';

const SIDES = { buy: 'Purchase', sell: 'Sale', exchange: 'Exchange' };
const OWNERS = { self: 'own account', spouse: 'spouse’s account', joint: 'joint account', dependent: 'child’s account' };

function wait({ daysToDisclose: days, dateCorrected }: Trade) {
  if (days === null) return <small>{dateCorrected ? 'wait unknown, because the trade date on the form was impossible' : 'wait unknown, because this corrects a report that could not be read'}</small>;
  if (days < 0) return <small>dated before the trade</small>;
  return days > 45 ? <small className="is-late">{plural(days, 'day')} later, late</small> : <small>{plural(days, 'day')} later</small>;
}

export function TradeTable({ trades, hide }: { trades: Trade[]; hide?: 'member' | 'stock' }) {
  return (
    <table className="stack">
      <thead>
        <tr>
          <th scope="col">Traded</th>
          {hide !== 'member' && <th scope="col">Member</th>}
          {hide !== 'stock' && <th scope="col">Asset</th>}
          <th scope="col">Action</th>
          <th scope="col">Amount</th>
          <th scope="col">Filed</th>
        </tr>
      </thead>
      <tbody>
        {trades.map((trade) => (
          <tr key={trade.id}>
            <td data-label="Traded" className="nowrap">{formatDate(trade.tradedOn)}{trade.dateCorrected && <small>date repaired</small>}</td>
            {hide !== 'member' && <td data-label="Member"><Link href={`/members/${trade.member.id}`}>{trade.member.name}</Link> <small className="inline">{seat(trade.member)}</small></td>}
            {hide !== 'stock' && <td data-label="Asset" className="asset">{trade.ticker && <><Link href={`/stocks/${trade.ticker}`}>{trade.ticker}</Link>{' '}</>}<span>{trade.asset}</span></td>}
            <td data-label="Action" className="nowrap"><span className={`action ${trade.side}`}><i className={`swatch ${trade.side}`} />{SIDES[trade.side]}{trade.partial && ', partial'}</span><small>{OWNERS[trade.owner]}</small></td>
            <td data-label="Amount" className="nowrap">{formatRange(trade.amount)}</td>
            <td data-label="Filed"><a href={trade.sourceUrl} target="_blank" rel="noreferrer">{trade.filedOn ? formatDate(trade.filedOn) : 'Filing'}</a>{wait(trade)}{trade.correctedOn && <small>corrected {formatDate(trade.correctedOn)}</small>}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
