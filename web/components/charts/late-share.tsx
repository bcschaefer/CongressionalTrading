'use client';

import { median } from 'd3-array';
import Link from 'next/link';
import { useState } from 'react';
import type { Overview } from '@ct/api/contract';
import { count, daysBefore, plural, seat } from '@/lib/format';

/** This helps a reader see whether late disclosure is this member's habit or one bad report. */
export function LateShare({ rows, today }: { rows: Overview['lateShare']; today: string }) {
  const [all, setAll] = useState(false);
  const ranked = rows.map((row) => ({ ...row, share: row.late / row.known })).toSorted((a, b) => b.share - a.share || b.known - a.known);
  const middle = median(ranked, (row) => row.share) ?? 0;
  const percent = (share: number) => (share > 0 && share < 0.01 ? 'under 1%' : `${Math.round(share * 100)}%`);
  return (
    <figure className="figure">
      <figcaption>
        <h2>Whose trades are disclosed late?</h2>
        <p>Members in office with 20 or more trades in the past three years.</p>
      </figcaption>
      <div className="shares">
        <div className="head" aria-hidden="true"><span /><span className="track"><i style={{ left: '0%' }}>0%</i><i style={{ left: '50%' }}>50%</i><i style={{ left: '100%' }}>100%</i></span><span /></div>
        <ol>
          {(all ? ranked : ranked.slice(0, 12)).map((row) => (
            <li key={row.member.id}>
              <Link href={`/trades?${new URLSearchParams({ member: row.member.id, from: daysBefore(today, 1095), ...(row.late > 0 && { late: 'true' }) })}`}>
                <span className="who">{row.member.name} <small>{seat(row.member)}</small></span>
                <span className="track" aria-hidden="true"><i className="stem" style={{ width: `${row.share * 100}%` }} /><i className="mark" style={{ left: `${row.share * 100}%` }} /><i className="middle" style={{ left: `${middle * 100}%` }} /></span>
                <span className="what"><strong>{percent(row.share)}</strong> <small>{row.late ? `${count(row.late)} of ${plural(row.known, 'trade')}, in ${plural(row.lateReports, 'report')}` : `none of ${plural(row.known, 'trade')}`}{row.scannedReports > 0 && ` (${count(row.scannedReports)} more on paper)`}</small></span>
              </Link>
            </li>
          ))}
        </ol>
      </div>
      <p className="fine">Dashed line marks the median member. {ranked.length > 12 && <button type="button" className="text" onClick={() => setAll(!all)}>{all ? 'Show the first 12' : `Show all ${count(ranked.length)} members`}</button>}</p>
    </figure>
  );
}
