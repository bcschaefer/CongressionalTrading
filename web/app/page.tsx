import Link from 'next/link';
import type { Overview } from '@ct/api/contract';
import { FlowChart } from '@/components/charts/flow-chart';
import { LateShare } from '@/components/charts/late-share';
import { WaitBar } from '@/components/charts/wait-bar';
import { FilingTable } from '@/components/filing-table';
import { api } from '@/lib/api';
import { count, plural } from '@/lib/format';

export default async function Home() {
  const data = (await api<Overview>('/overview'))!;
  const { lastYear, totals } = data;
  const today = new Date().toISOString().slice(0, 10);
  return (
    <>
      <section className="lead">
        <h1>{lastYear.lateMembers ? `${count(lastYear.lateMembers)} of ${plural(lastYear.members, 'member')} of Congress took more than 45 days to disclose a trade in the past year` : 'Every member of Congress disclosed their trades in the past year within 45 days'}</h1>
        <p className="summary">
          {count(totals.trades)} trades since {totals.since?.slice(0, 4)}, read from official filings. <Link href="/about">About the data</Link>
        </p>
      </section>
      <WaitBar title={`All members since ${totals.since?.slice(0, 4)}`} waits={data.waits} />
      {data.lateShare.length > 0 && <LateShare rows={data.lateShare} today={today} />}
      <FlowChart months={data.months} today={today} title="Purchases and sales by members of Congress" />
      <section>
        <div className="section-head"><h2>Latest filings</h2><Link href="/trades?sort=filed">All trades, newest filings first</Link></div>
        <FilingTable reports={data.latest} />
      </section>
    </>
  );
}
