import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import type { Holdings, MemberDetail, Overlaps, TradePage, Votes } from '@ct/api/contract';
import { FlowChart } from '@/components/charts/flow-chart';
import { HoldingsByKind } from '@/components/charts/range-bars';
import { SplitBars } from '@/components/charts/split-bars';
import { WaitBar } from '@/components/charts/wait-bar';
import { WorthChart } from '@/components/charts/worth-chart';
import { CommitteeOverlaps } from '@/components/overlaps';
import { Portrait } from '@/components/portrait';
import { Stats } from '@/components/stats';
import { TradeTable } from '@/components/trade-table';
import { api } from '@/lib/api';
import { chamberTitle, count, formatDate, formatRange, ordinal, partyName, place, plural, toMonths } from '@/lib/format';

type Props = { params: Promise<{ id: string }>; searchParams: Promise<{ year?: string }> };
const load = (id: string) => (/^[A-Za-z]\d{6}$/.test(id) ? api<MemberDetail>(`/members/${id.toUpperCase()}`) : null);

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const detail = await load((await params).id);
  if (!detail) return { title: 'Not found' };
  return { title: detail.member.name, description: `Disclosed trades and net worth of ${detail.member.name}.`, alternates: { canonical: `/members/${detail.member.id}` } };
}

const POSITIONS = { yea: 'Yea', nay: 'Nay', present: 'Present', absent: 'Did not vote' };

export default async function Member({ params, searchParams }: Props) {
  const detail = await load((await params).id);
  if (!detail) notFound();
  const { member, summary, netWorth } = detail;
  const asked = Number((await searchParams).year);
  const year = netWorth.find((entry) => entry.year === asked)?.year ?? netWorth.at(-1)?.year;
  const [latest, overlaps, holdings, votes] = await Promise.all([
    summary.trades ? api<TradePage>(`/trades?member=${member.id}&pageSize=10`) : null,
    summary.trades ? api<Overlaps>(`/members/${member.id}/overlaps`) : null,
    year ? api<Holdings>(`/members/${member.id}/holdings/${year}`) : null,
    api<Votes>(`/members/${member.id}/votes`),
  ]);
  const papers = detail.scannedReports.filter((report) => report.kind === 'ptr');
  const chamber = member.chamber === 'house' ? 'House' : 'Senate';
  const days = (value: number | null) => (value === null ? 'Unknown' : plural(Math.round(value), 'day'));
  return (
    <>
      <section className="lead person">
        <Portrait id={member.id} name={member.name} size={120} />
        <div>
          <h1>{member.name}</h1>
          <p className="summary">{chamberTitle(member)} for {place(member)}. {partyName(member.party)}. {member.inOffice ? `In Congress since ${member.tookOffice.slice(0, 4)}.` : `Left Congress in ${member.leftOffice?.slice(0, 4)}.`}</p>
          {detail.committees.length > 0 && <p className="summary">Committees today: {detail.committees.map((committee) => `${committee.name}${committee.title ? ` (${committee.title})` : ''}`).join('; ')}.</p>}
        </div>
      </section>
      {summary.trades > 0 && (
        <Stats items={[
          { label: 'Trades', value: count(summary.trades), note: `${summary.late ? count(summary.late) : 'none'} disclosed after 45 days` },
          { label: 'Bought', value: summary.buys ? formatRange(summary.buyValue) : 'Nothing', note: plural(summary.buys, 'purchase') },
          { label: 'Sold', value: summary.sells ? formatRange(summary.sellValue) : 'Nothing', note: plural(summary.sells, 'sale') },
          { label: 'Median time to disclose', value: days(summary.medianDays), note: `${days(summary.chamberMedianDays)} for all ${chamber} trades` },
        ]} />
      )}
      {papers.length > 0 && (
        <details className="aside">
          <summary>{summary.trades ? `${plural(papers.length, 'trade report')} filed on paper ${papers.length === 1 ? 'is' : 'are'} not included on this page` : `This member filed ${plural(papers.length, 'trade report')} on paper, which this site cannot read`}</summary>
          <p>Open the originals: {papers.map((report) => <a key={report.sourceUrl} href={report.sourceUrl} target="_blank" rel="noreferrer">{report.filedOn ? formatDate(report.filedOn) : 'undated'}</a>)}</p>
        </details>
      )}
      {summary.trades > 0
        ? (
          <>
            <WaitBar title="How long the public waited" waits={detail.waits} member={member.id} reports={summary.lateReports} />
            <FlowChart title="Purchases and sales" months={toMonths(detail.points)} filter={{ member: member.id }} today={member.inOffice ? new Date().toISOString().slice(0, 10) : summary.lastTradedOn!} />
          </>
        )
        : <p className="empty">{papers.length ? 'Trades not shown: this member files on paper.' : 'This member has not disclosed any trades since 2012.'}</p>}
      {overlaps && overlaps.total > 0 && <CommitteeOverlaps data={overlaps} />}
      {latest && latest.trades.length > 0 && (
        <section>
          <div className="section-head"><h2>Latest trades</h2>{latest.total > latest.trades.length && <Link href={`/trades?member=${member.id}`}>All {count(latest.total)} trades</Link>}</div>
          <TradeTable trades={latest.trades} hide="member" />
        </section>
      )}
      {detail.tickers.length > 0 && (
        <SplitBars title="What they traded most" rows={detail.tickers.slice(0, 10).map((item) => ({ id: item.ticker, href: `/trades?member=${member.id}&ticker=${item.ticker}`, name: item.ticker, detail: item.name ?? undefined, buys: item.buys, sells: item.sells }))} />
      )}
      {netWorth.length > 0 && <WorthChart years={netWorth} />}
      {holdings && holdings.holdings?.length > 0 && (
        <section id="holdings">
          <div className="section-head"><h2>Holdings reported for {holdings.year}</h2><a href={holdings.sourceUrl} target="_blank" rel="noreferrer">Original report</a></div>
          <nav className="years" aria-label="Report year">{netWorth.map((entry) => <Link key={entry.year} href={`/members/${member.id}?year=${entry.year}#holdings`} aria-current={entry.year === holdings.year ? 'page' : undefined} scroll={false}>{entry.year}</Link>)}</nav>
          <HoldingsByKind holdings={holdings.holdings} />
          <details className="as-table"><summary>Show all {count(holdings.holdings.length)} items</summary>
          <div className="scroll">
            <table className="stack">
              <thead><tr><th scope="col">Name</th><th scope="col">Kind</th><th scope="col">Owner</th><th scope="col">Value</th></tr></thead>
              <tbody>
                {holdings.holdings.map((item, index) => (
                  <tr key={index}>
                    <td data-label="Name" className="asset">{item.ticker && <>{item.ticker} </>}<span>{item.name}</span></td>
                    <td data-label="Kind">{item.kind === 'liability' ? 'Debt' : item.category}</td>
                    <td data-label="Owner">{item.owner === 'self' ? 'Self' : item.owner === 'dependent' ? 'Child' : item.owner === 'joint' ? 'Joint' : 'Spouse'}</td>
                    <td data-label="Value" className="nowrap">{formatRange(item.value)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          </details>
        </section>
      )}
        {votes && votes.votes.length > 0 && (
          <section>
            <h2>Recent votes</h2>
            <p className="intro">Missed {count(votes.missed)} of {plural(votes.total, 'vote')} in the {ordinal(votes.votes[0]!.congress)} Congress.</p>
            <ul className="plain">
              {votes.votes.slice(0, 8).map((vote) => (
                <li key={vote.number}><span><strong>{POSITIONS[vote.position]}</strong> {[vote.bill, vote.question].filter(Boolean).join(': ') || 'Roll call'}{vote.description && <small>{vote.description}</small>}</span><small className="nowrap">{formatDate(vote.date)}</small></li>
              ))}
            </ul>
          </section>
        )}
    </>
  );
}
