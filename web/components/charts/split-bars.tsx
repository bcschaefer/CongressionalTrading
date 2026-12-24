import Link from 'next/link';
import { count } from '@/lib/format';

export type SplitRow = { id: string; href: string; name: string; detail?: string; buys: number; sells: number };

/** Ranked rows with sales to the left of a center line and purchases to the right. */
export function SplitBars({ title, note, rows }: { title: string; note?: string; rows: SplitRow[] }) {
  const largest = Math.max(1, ...rows.flatMap((row) => [row.buys, row.sells]));
  const share = (value: number) => `${(value / largest) * 100}%`;
  return (
    <figure className="figure">
      <figcaption>
        <h2>{title}</h2>
        {note && <p>{note}</p>}
      </figcaption>
      <div className="split">
        <div className="head" aria-hidden="true"><span /><span><i className="swatch sell" />Sales</span><span><i className="swatch buy" />Purchases</span></div>
        <ol>
          {rows.map((row) => (
            <li key={row.id}>
              <Link href={row.href}>
                <span className="who">{row.name} {row.detail && <small>{row.detail}</small>}</span>
                <span className="side left"><em>{count(row.sells)}<span className="sr"> sales</span></em><i className="sell" style={{ width: share(row.sells) }} /></span>
                <span className="side right"><i className="buy" style={{ width: share(row.buys) }} /><em>{count(row.buys)}<span className="sr"> purchases</span></em></span>
              </Link>
            </li>
          ))}
        </ol>
      </div>
    </figure>
  );
}
