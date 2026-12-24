import type { Metadata } from 'next';
import type { Oversight, Status } from '@ct/api/contract';
import { api } from '@/lib/api';
import { count, formatDate } from '@/lib/format';

export const metadata: Metadata = { title: 'About the data' };

export default async function About() {
  const [status, oversight] = await Promise.all([api<Status>('/status').catch(() => null), api<Oversight>('/oversight').catch(() => null)]);
  const report = process.env.REPORT_ERRORS_URL;
  return (
    <article className="prose">
      <h1>About the data</h1>
      <p>The STOCK Act of 2012 requires members of Congress to report trades over $1,000 by themselves, their spouse or their dependent children, within 45 days at the latest. This site reads those reports from the House Clerk and the Senate once a day.</p>
      {status && (
        <>
          <h2>What has been read</h2>
          {status.lastRun && status.lastRun.failedStages.length > 0 && <p>The last update, on {formatDate(status.lastRun.startedAt)}, could not finish these steps: {status.lastRun.failedStages.join(', ').replaceAll('_', ' ')}.</p>}
          <div className="scroll">
            <table>
              <thead><tr><th scope="col">Reports</th><th scope="col" className="number">Filed</th><th scope="col" className="number">Read</th><th scope="col" className="number">Scanned images</th><th scope="col" className="number">No longer available</th><th scope="col" className="number">Waiting</th><th scope="col" className="nowrap">Newest</th></tr></thead>
              <tbody>
                {status.coverage.map((row) => (
                  <tr key={row.chamber + row.kind}>
                    <td>{row.chamber === 'house' ? 'House' : 'Senate'} {row.kind === 'ptr' ? 'trades' : 'annual reports'}</td>
                    {[row.filings, row.read, row.scanned, row.withdrawn, row.unread].map((value, index) => <td key={index} className="number">{count(value)}</td>)}
                    <td className="nowrap">{row.newestFiling ? formatDate(row.newestFiling) : ''}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
      <h2>What to keep in mind</h2>
      <ul>
        <li><strong>Paper reports are missing.</strong> They are linked on the member&rsquo;s page but not in the totals.</li>
        <li><strong>The latest weeks are always incomplete,</strong> because reports can arrive 45 days after a trade.</li>
        <li><strong>&ldquo;Late&rdquo; means more than 45 days</strong> from trade to report.</li>
        <li id="net-worth"><strong>Net worth is an estimate.</strong> Annual reports give each asset and debt as a range. We add up the middle of each range, assets minus debts. An amount given only as &ldquo;over $1,000,000&rdquo; counts as $1,000,000, so the true figure may be higher.</li>
        <li><strong>Net worth is often too low for homeowners.</strong> Reports leave out personal homes and government retirement accounts, but include mortgages on those homes. Some members also list a share of a building as the asset and the whole loan as the debt. The figure can even be below zero.</li>
        <li><strong>Some older holdings have no stated type.</strong> For House reports for 2013 to 2017 we take the type from later reports or from the ticker where that is clear.</li>
        <li id="market"><strong>Ahead of the market</strong> compares a stock&rsquo;s price move in the 90 days after a trade with the S&amp;P 500 fund SPY, without dividends. Options, bonds, companies without a price and trades from the last 90 days are left out. It is not the member&rsquo;s actual profit. The figure for a member is the median of their trades. The list of members shows it only from 20 different trades on 10 days, because a few trades or one big day can look good or bad by chance.</li>
        <li><strong>Committees named beside a member are today&rsquo;s.</strong> Only the section on committee work uses the committees of the day of the trade.</li>
      </ul>
      <h2 id="committee-work">Trades overlapping with committee work</h2>
      <p>Member pages list some trades in industries that the member&rsquo;s own committee oversaw. These overlaps come from public records. They do not show that anyone broke a law or used inside information. The same rules apply to every member:</p>
      <ul>
        <li><strong>The member sat on the committee on the day of the trade.</strong> A seat counts only between two complete public lists that both name the member. The lists begin in {oversight?.since ? formatDate(oversight.since) : 'November 2012'}. Trades around the start of a new Congress, or close to a change of committee, may be missing.</li>
        <li><strong>The committee oversees the industry</strong> according to the rules of the House or Senate, quoted below. Committees that touch almost every industry, such as Appropriations, are left out.</li>
        <li><strong>The company is in that industry.</strong> Companies come from today&rsquo;s S&amp;P 500. Any that did not clearly fit one industry were left out. Smaller companies, funds and bonds are not covered.</li>
        <li><strong>And at least one of these is true:</strong> the trade was disclosed after more than 45 days; it was the member&rsquo;s first in any company listed for that industry, after at least 20 other trades over a year or more; or its amount was higher than each of at least 20 earlier trades. The last two are never used after a report that could not be read, such as one on paper.</li>
      </ul>
      <p>A trade that is not listed was not cleared: the data may not cover it. There is no score or ranking.{report && <> If something is wrong, please <a href={report}>report it</a>.</>}</p>
      {oversight && oversight.industries.length > 0 && (
        <details>
          <summary>Industries, committees and companies</summary>
          <div className="scroll">
            <table className="stack">
              <thead><tr><th scope="col">Industry</th><th scope="col">Committees, and what the rules say</th><th scope="col">Companies</th></tr></thead>
              <tbody>
                {oversight.industries.map((industry) => (
                  <tr key={industry.label}>
                    <td data-label="Industry">{industry.label}</td>
                    <td data-label="Committees" className="facts">{industry.committees.map((committee) => <span key={committee.name}>{committee.name}: <a href={committee.sourceUrl}>&ldquo;{committee.ruleText}&rdquo;</a></span>)}</td>
                    <td data-label="Companies">{industry.companies.map((company) => company.name).join(', ')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      )}
      <h2>Sources</h2>
      <ul>
        <li>House reports: <a href="https://disclosures-clerk.house.gov/FinancialDisclosure">Clerk of the House</a></li>
        <li>Senate reports: <a href="https://efdsearch.senate.gov/search/">Senate electronic financial disclosures</a></li>
        <li>Members and committees: <a href="https://github.com/unitedstates/congress-legislators">congress-legislators</a></li>
        <li>Votes: <a href="https://voteview.com">Voteview</a></li>
        <li>Prices: Yahoo Finance daily closes, adjusted for splits</li>
      </ul>
      <p><a href="https://www.law.cornell.edu/uscode/text/5/13107">Federal law</a> forbids using House and Senate reports for commercial purposes (except by news media informing the public), for credit ratings, or to solicit money.</p>
    </article>
  );
}
