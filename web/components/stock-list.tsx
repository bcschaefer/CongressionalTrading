'use client';

import Link from 'next/link';
import { useState } from 'react';
import type { TickerFlow } from '@ct/api/contract';
import { count, formatDate, formatRange, plural } from '@/lib/format';

const SORTS = {
  members: { label: 'Most members', compare: (a: TickerFlow, b: TickerFlow) => b.members - a.members },
  trades: { label: 'Most trades', compare: (a: TickerFlow, b: TickerFlow) => b.buys + b.sells - a.buys - a.sells },
  recent: { label: 'Latest trade', compare: (a: TickerFlow, b: TickerFlow) => b.lastTradedOn.localeCompare(a.lastTradedOn) },
  ticker: { label: 'Ticker', compare: (a: TickerFlow, b: TickerFlow) => a.ticker.localeCompare(b.ticker) },
};

export function StockList({ stocks }: { stocks: TickerFlow[] }) {
  const [text, setText] = useState('');
  const [sort, setSort] = useState<keyof typeof SORTS>('members');
  const [shown, setShown] = useState(75);
  const needle = text.trim().toLowerCase();
  const matching = stocks.filter((stock) => !needle || stock.ticker.toLowerCase().startsWith(needle) || stock.name?.toLowerCase().includes(needle)).toSorted(SORTS[sort].compare);
  return (
    <>
      <div className="filters">
        <label>Ticker or company<input type="search" id="stock-name" value={text} onChange={(event) => setText(event.target.value)} /></label>
        <label>Sort by<select id="stock-sort" value={sort} onChange={(event) => setSort(event.target.value as keyof typeof SORTS)}>{Object.entries(SORTS).map(([key, item]) => <option key={key} value={key}>{item.label}</option>)}</select></label>
      </div>
      <p className="result-count" role="status">{plural(matching.length, 'stock')}</p>
        <table className="stack">
          <thead><tr><th scope="col">Stock or fund</th><th scope="col">Members</th><th scope="col">Purchases and sales</th><th scope="col">Bought</th><th scope="col">Sold</th><th scope="col">Latest trade</th></tr></thead>
          <tbody>
            {matching.slice(0, shown).map((stock) => {
              const total = Math.max(1, stock.buys + stock.sells);
              return (
                <tr key={stock.ticker}>
                  <td data-label="Stock" className="asset"><Link href={`/stocks/${stock.ticker}`}>{stock.ticker}</Link> <span>{stock.name}</span></td>
                  <td data-label="Members">{count(stock.members)}</td>
                  <td data-label="Trades">
                    <span className="mix" aria-hidden="true">{stock.buys > 0 && <i className="buy" style={{ flexGrow: stock.buys / total }} />}{stock.sells > 0 && <i className="sell" style={{ flexGrow: stock.sells / total }} />}</span>
                    <small>{plural(stock.buys, 'purchase')}, {plural(stock.sells, 'sale')}</small>
                  </td>
                  <td data-label="Bought" className="nowrap">{stock.buys ? formatRange(stock.buyValue) : 'none'}</td>
                  <td data-label="Sold" className="nowrap">{stock.sells ? formatRange(stock.sellValue) : 'none'}</td>
                  <td data-label="Latest trade" className="nowrap">{formatDate(stock.lastTradedOn)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      {!matching.length && <p className="empty">No stock matches &ldquo;{text}&rdquo;.</p>}
      {matching.length > shown && <button type="button" className="button" onClick={() => setShown(shown + 150)}>Show more</button>}
    </>
  );
}
