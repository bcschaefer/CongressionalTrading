import Link from 'next/link';
import type { Holdings } from '@ct/api/contract';
import { count, formatRange, money, plural } from '@/lib/format';
import { readHoldings, type Kind, type Line } from '@/lib/holdings';

const OWNERS = { self: 'Self', spouse: 'Spouse', joint: 'Joint', dependent: 'Child' };
const FIRST = 12;
const some = (lines: Line[], limit: number) => {
  const names = lines.slice(0, limit).map((line) => line.name);
  // Many names contain a comma, as in "Amazon.com, Inc."
  return names.join('; ') + (lines.length > limit ? `; and ${count(lines.length - limit)} more` : '');
};

function Lots({ lines, member, yearBefore }: { lines: Line[]; member: string; yearBefore: number | null }) {
  return (
    <ul>
      {lines.map((line, index) => (
        <li key={index}>
          <span className="item">
            {line.name}
            {line.ticker && <small>{line.trades > 0 ? <Link href={`/trades?member=${member}&ticker=${line.ticker}`}>{line.ticker}, {plural(line.trades, 'reported trade')}</Link> : line.ticker}</small>}
          </span>
          <span className="owner">{line.owners.map((owner) => OWNERS[owner]).join(', ')}</span>
          <span className="value">{formatRange(line.value)}</span>
          {yearBefore && line.change && <span className="was">{line.change === 'new' ? `not listed for ${yearBefore}` : `was ${formatRange(line.change.was)}`}</span>}
        </li>
      ))}
    </ul>
  );
}

function KindRow({ kind, largest, open, member, yearBefore }: { kind: Kind; largest: number; open: boolean; member: string; yearBefore: number | null }) {
  const rest = kind.lines.slice(FIRST);
  return (
    <details className={`kind${kind.debt ? ' debt' : ''}`} open={open}>
      <summary>
        <span className="who"><b>{kind.name}</b> <small>{count(kind.lines.length)}</small></span>
        <span className="size" aria-hidden="true"><i style={{ width: `${(kind.estimate / largest) * 100}%` }} /></span>
        <span className="worth">{kind.openEnded ? 'over' : 'about'} {money(kind.estimate)}</span>
        <small className="names">{some(kind.lines, 4)}</small>
      </summary>
      <div className={`lots${yearBefore ? ' compared' : ''}`}>
        <div className="head" aria-hidden="true"><span>Name</span><span>Owner</span><span>Reported value</span>{yearBefore && <span>Report for {yearBefore}</span>}</div>
        <Lots lines={kind.lines.slice(0, FIRST)} member={member} yearBefore={yearBefore} />
        {rest.length > 0 && <details><summary>Show {count(rest.length)} more</summary><Lots lines={rest} member={member} yearBefore={yearBefore} /></details>}
      </div>
    </details>
  );
}

/** This helps a reader see what a member owns while making laws that may affect it, and what changed. */
export function HoldingsList({ data, before, member, years }: { data: Holdings; before: Holdings | null; member: string; years: number[] }) {
  const { kinds, assets, debts, spouse, added, gone, withoutValue } = readHoldings(data.holdings, before?.holdings ?? null);
  const largest = Math.max(1, ...kinds.map((kind) => kind.estimate));
  return (
    <section id="holdings">
      <div className="section-head"><h2>What was owned and owed, {data.year}</h2><a href={data.sourceUrl} target="_blank" rel="noreferrer">Original report</a></div>
      <p className="intro">
        About {money(assets)} in assets{debts > 0 ? ` and ${money(debts)} in debts` : ', and no debts listed'}.
        {assets > 0 && spouse / assets >= 0.1 && ` About ${money(spouse)} of the assets are listed as a spouse’s.`}
      </p>
      <nav className="years" aria-label="Report year">{years.map((year) => <Link key={year} href={`/members/${member}?year=${year}#holdings`} aria-current={year === data.year ? 'page' : undefined} scroll={false}>{year}</Link>)}</nav>
      <div className="kinds" key={data.year}>
        {kinds.map((kind, index) => <KindRow key={kind.name} kind={kind} largest={largest} open={index === 0} member={member} yearBefore={before?.year ?? null} />)}
      </div>
      {before && added.length > 0 && <p className="fine">Not listed for {before.year}: {some(added, 8)}</p>}
      {before && gone.length > 0 && <p className="fine changes">Listed for {before.year} but no longer: {some(gone, 8)}</p>}
      <p className="fine changes">
        Amounts per kind add up the middle of each reported range. The same share in several accounts is shown once.
        {withoutValue > 0 && ` ${plural(withoutValue, 'item')} with a value of “None” ${withoutValue === 1 ? 'is' : 'are'} left out. The form uses that for things sold during the year.`}
      </p>
    </section>
  );
}
