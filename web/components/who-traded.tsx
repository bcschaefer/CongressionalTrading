'use client';

import Link from 'next/link';
import { useState } from 'react';
import type { Range, Side } from '@ct/api/contract';
import { count, formatRange, plural } from '@/lib/format';

export type Trader = { id: string; name: string; seat: string; committees: string[]; trades: number; late: number; buys: number; sells: number; bought: Range; sold: Range; marks: [at: number, side: Side][] };

/** This helps a reader see who traded a company, when, and whether their committees may have power over it. */
export function WhoTraded({ traders, years, ticker }: { traders: Trader[]; years: { at: number; label: string }[]; ticker: string }) {
  const [all, setAll] = useState(false);
  return (
    <section>
      <div className="section-head"><h2>Who traded it</h2></div>
      <p className="intro">Purchases above the line, sales below. Committees are current, not at the time of the trade.</p>
      <table className="stack traders">
        <thead>
          <tr>
            <th scope="col">Member</th>
            <th scope="col" className="when"><span className="years-axis" aria-hidden="true">{years.map((year) => <i key={year.label} style={{ left: `${year.at}%` }}>{year.label}</i>)}</span><span className="sr">When</span></th>
            <th scope="col">Bought</th>
            <th scope="col">Sold</th>
            <th scope="col">Disclosed after 45 days</th>
          </tr>
        </thead>
        <tbody>
          {(all ? traders : traders.slice(0, 12)).map((row) => (
            <tr key={row.id}>
              <td className="lead-cell"><Link href={`/members/${row.id}`}>{row.name}</Link> <small className="inline">{row.seat}</small>{row.committees.length > 0 && <small>{row.committees.join('; ')}</small>}</td>
              <td className="when">
                <svg width="100%" height="30" aria-hidden="true">
                  <line className="axis" x1="0" x2="100%" y1="15" y2="15" />
                  {row.marks.map(([at, side]) => <rect key={`${at}${side}`} className={side} x={`${at}%`} width="2.5" y={side === 'sell' ? 16 : side === 'buy' ? 3 : 10} height={side === 'exchange' ? 10 : 11} />)}
                </svg>
              </td>
              <td data-label="Bought" className="nowrap">{row.buys ? formatRange(row.bought) : 'nothing'}{row.buys > 0 && <small>{plural(row.buys, 'purchase')}</small>}</td>
              <td data-label="Sold" className="nowrap">{row.sells ? formatRange(row.sold) : 'nothing'}{row.sells > 0 && <small>{plural(row.sells, 'sale')}</small>}</td>
              <td data-label="Disclosed after 45 days"><Link href={`/trades?ticker=${ticker}&member=${row.id}`}>{row.late ? `${count(row.late)} of ${plural(row.trades, 'trade')}` : `none of ${count(row.trades)}`}</Link></td>
            </tr>
          ))}
        </tbody>
      </table>
      {traders.length > 12 && <p className="fine"><button type="button" className="text" onClick={() => setAll(!all)}>{all ? 'Show the first 12' : `Show all ${count(traders.length)} members`}</button></p>}
    </section>
  );
}
