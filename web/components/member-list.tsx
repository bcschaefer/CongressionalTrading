'use client';

import Link from 'next/link';
import { useState } from 'react';
import type { MemberSummary } from '@ct/api/contract';
import { count, formatDate, money, partyName, plural, points, seat } from '@/lib/format';
import { sortMembers, SORTS, type SortKey } from '@/lib/sort-members';
import { Portrait } from './portrait';

const COLUMNS: { key: SortKey; label: string }[] = [
  { key: 'name', label: 'Member' }, { key: 'trades', label: 'Trades' }, { key: 'late', label: 'Disclosed late' }, { key: 'market', label: 'Against the market' }, { key: 'worth', label: 'Net worth' },
];

/** This helps a reader find a member, and see at a glance how they trade, how late they report and what they own. */
export function MemberList({ members }: { members: MemberSummary[] }) {
  const [text, setText] = useState('');
  const [chamber, setChamber] = useState('');
  const [party, setParty] = useState('');
  const [state, setState] = useState('');
  const [service, setService] = useState('current');
  const [sort, setSort] = useState<{ key: SortKey; reversed: boolean }>({ key: 'trades', reversed: false });
  const [shown, setShown] = useState(60);
  const states = [...new Set(members.map((member) => member.state))].sort();
  const matching = sortMembers(members.filter((member) => (!text || member.name.toLowerCase().includes(text.toLowerCase())) && (!chamber || member.chamber === chamber) && (!party || member.party === party)
    && (!state || member.state === state) && (!service || member.inOffice === (service === 'current'))), sort.key, sort.reversed);
  return (
    <>
      <div className="filters">
        <label>Name<input type="search" id="member-name" value={text} onChange={(event) => setText(event.target.value)} /></label>
        <label>Serving<select id="member-service" value={service} onChange={(event) => setService(event.target.value)}><option value="current">In office</option><option value="former">Former</option><option value="">All</option></select></label>
        <label>Chamber<select id="member-chamber" value={chamber} onChange={(event) => setChamber(event.target.value)}><option value="">Both</option><option value="house">House</option><option value="senate">Senate</option></select></label>
        <label>Party<select id="member-party" value={party} onChange={(event) => setParty(event.target.value)}><option value="">All</option>{['D', 'R', 'I'].map((code) => <option key={code} value={code}>{partyName(code)}</option>)}</select></label>
        <label>State<select id="member-state" value={state} onChange={(event) => setState(event.target.value)}><option value="">All</option>{states.map((code) => <option key={code}>{code}</option>)}</select></label>
        <label>Sort by<select id="member-sort" value={sort.key} onChange={(event) => setSort({ key: event.target.value as SortKey, reversed: false })}>{Object.entries(SORTS).map(([key, item]) => <option key={key} value={key}>{item.label}</option>)}</select></label>
      </div>
      <p className="result-count"><span role="status">{plural(matching.length, 'member')}, {SORTS[sort.key].order[sort.reversed ? 1 : 0]} first</span> <button type="button" className="text" onClick={() => setSort({ ...sort, reversed: !sort.reversed })}>Reverse</button></p>
      {matching.length > 0 && (
        <table className="members" data-sort={sort.key}>
          <thead>
            <tr>
              {COLUMNS.map(({ key, label }) => {
                const chosen = sort.key === key;
                const descending = (key === 'name') === sort.reversed;
                return (
                  <th key={key} scope="col" className={key} aria-sort={chosen ? (descending ? 'descending' : 'ascending') : undefined}>
                    <button type="button" onClick={() => setSort({ key, reversed: chosen && !sort.reversed })}>{label}<i aria-hidden="true">{chosen ? (descending ? '↓' : '↑') : ''}</i></button>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {matching.slice(0, shown).map((member) => (
              <tr key={member.id}>
                <td className="name">
                  <div>
                    <Portrait id={member.id} name={member.name} size={44} />
                    <span><Link href={`/members/${member.id}`}>{member.name}</Link><small>{member.chamber === 'house' ? 'House' : 'Senate'}, {seat(member)}</small></span>
                  </div>
                </td>
                <td className="trades" data-label="Trades">
                  {member.trades ? count(member.trades) : member.scannedReports ? 'On paper only' : 'None'}
                  <small>{member.lastTradedOn ? `latest ${formatDate(member.lastTradedOn)}` : member.scannedReports ? `${plural(member.scannedReports, 'report')} not readable` : ''}</small>
                </td>
                <td className="late" data-label="Disclosed late">{member.trades > 0 && (member.late ? count(member.late) : 'None')}{member.trades > 0 && <small>over 45 days</small>}</td>
                <td className="market" data-label="Against the market">
                  {member.market.edge !== null ? points(member.market.edge) : member.trades > 0 && <span className="none">Too few to compare</span>}
                  {member.market.edge !== null && <small>{Math.round((member.market.ahead / member.market.compared) * 100)}% of {count(member.market.compared)} ahead</small>}
                </td>
                <td className="worth" data-label="Net worth">
                  {member.netWorth ? `about ${money(member.netWorth.estimate)}` : <span className="none">Not available</span>}
                  {member.netWorth && <small>estimate, {member.netWorth.year}</small>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {!matching.length && <p className="empty">No member matches these filters.</p>}
      {matching.length > shown && <button type="button" className="button" onClick={() => setShown(shown + 120)}>Show more</button>}
      <p className="fine">
        Against the market: how the stocks did compared with the S&amp;P 500 in the 90 days after each trade. The figure is the median trade, and a sale is ahead if the stock then did worse.
        It needs at least 20 different trades on 10 days, and is not the member&rsquo;s actual profit. <Link href="/about#market">How this is worked out</Link>
      </p>
      <p className="fine">
        Net worth: an estimate from the ranges members report. Their own homes are left out but the mortgages count, and some list a share of a building with the whole loan, so it can be far too low or below zero. <Link href="/about#net-worth">How this is worked out</Link>
      </p>
    </>
  );
}
