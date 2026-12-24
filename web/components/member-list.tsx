'use client';

import Link from 'next/link';
import { useState } from 'react';
import type { MemberSummary } from '@ct/api/contract';
import { count, formatDate, money, partyName, plural, seat } from '@/lib/format';
import { Portrait } from './portrait';

const SORTS = {
  trades: { label: 'Most trades', compare: (a: MemberSummary, b: MemberSummary) => b.trades - a.trades },
  recent: { label: 'Latest trade', compare: (a: MemberSummary, b: MemberSummary) => (b.lastTradedOn ?? '').localeCompare(a.lastTradedOn ?? '') },
  late: { label: 'Most disclosed late', compare: (a: MemberSummary, b: MemberSummary) => b.late - a.late },
  worth: { label: 'Highest net worth', compare: (a: MemberSummary, b: MemberSummary) => (b.netWorth?.estimate ?? -Infinity) - (a.netWorth?.estimate ?? -Infinity) },
  name: { label: 'Name', compare: () => 0 },
};

export function MemberList({ members }: { members: MemberSummary[] }) {
  const [text, setText] = useState('');
  const [chamber, setChamber] = useState('');
  const [party, setParty] = useState('');
  const [state, setState] = useState('');
  const [service, setService] = useState('current');
  const [sort, setSort] = useState<keyof typeof SORTS>('trades');
  const [shown, setShown] = useState(60);
  const states = [...new Set(members.map((member) => member.state))].sort();
  const matching = members
    .filter((member) => (!text || member.name.toLowerCase().includes(text.toLowerCase())) && (!chamber || member.chamber === chamber) && (!party || member.party === party)
      && (!state || member.state === state) && (!service || member.inOffice === (service === 'current')))
    .toSorted(SORTS[sort].compare);
  return (
    <>
      <div className="filters">
        <label>Name<input type="search" id="member-name" value={text} onChange={(event) => setText(event.target.value)} /></label>
        <label>Serving<select id="member-service" value={service} onChange={(event) => setService(event.target.value)}><option value="current">In office</option><option value="former">Former</option><option value="">All</option></select></label>
        <label>Chamber<select id="member-chamber" value={chamber} onChange={(event) => setChamber(event.target.value)}><option value="">Both</option><option value="house">House</option><option value="senate">Senate</option></select></label>
        <label>Party<select id="member-party" value={party} onChange={(event) => setParty(event.target.value)}><option value="">All</option>{['D', 'R', 'I'].map((code) => <option key={code} value={code}>{partyName(code)}</option>)}</select></label>
        <label>State<select id="member-state" value={state} onChange={(event) => setState(event.target.value)}><option value="">All</option>{states.map((code) => <option key={code}>{code}</option>)}</select></label>
        <label>Sort by<select id="member-sort" value={sort} onChange={(event) => setSort(event.target.value as keyof typeof SORTS)}>{Object.entries(SORTS).map(([key, item]) => <option key={key} value={key}>{item.label}</option>)}</select></label>
      </div>
      <p className="result-count" role="status">{plural(matching.length, 'member')}</p>
      <ul className="people">
        {matching.slice(0, shown).map((member) => (
          <li key={member.id}>
            <Link href={`/members/${member.id}`}>
              <Portrait id={member.id} name={member.name} size={44} />
              <span>
                <span className="name">{member.name}</span>
                <small>{member.chamber === 'house' ? 'House' : 'Senate'}, {seat(member)}</small>
              </span>
              <span className="facts">
                <span>{member.trades ? plural(member.trades, 'trade') : member.scannedReports ? 'Only paper reports' : 'No trades'}</span>
                <small>{member.lastTradedOn ? `latest ${formatDate(member.lastTradedOn)}` : member.scannedReports ? `${count(member.scannedReports)} not readable` : 'none disclosed'}</small>
              </span>
              <span className="facts">
                <span>{member.trades ? (member.late ? `${count(member.late)} late` : 'None late') : ''}</span>
                <small>{member.trades ? 'over 45 days' : ''}</small>
              </span>
              <span className="facts worth">
                <span>{member.netWorth ? `about ${money(member.netWorth.estimate)}` : 'Not available'}</span>
                <small>{member.netWorth ? `estimated net worth, ${member.netWorth.year}` : 'net worth'}</small>
              </span>
            </Link>
          </li>
        ))}
      </ul>
      {!matching.length && <p className="empty">No member matches these filters.</p>}
      {matching.length > shown && <button type="button" className="button" onClick={() => setShown(shown + 120)}>Show more</button>}
    </>
  );
}
