import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import type { StockDetail, TradePage } from '@ct/api/contract';
import { FlowChart } from '@/components/charts/flow-chart';
import { PriceChart } from '@/components/charts/price-chart';
import { Stats } from '@/components/stats';
import { TradeTable } from '@/components/trade-table';
import { WhoTraded, type Trader } from '@/components/who-traded';
import { api } from '@/lib/api';
import { count, daysBefore, formatDate, formatRange, plural, seat, toMonths } from '@/lib/format';

type Props = { params: Promise<{ ticker: string }> };
const load = (ticker: string) => (/^[A-Za-z][A-Za-z0-9.]{0,11}$/.test(ticker) ? api<StockDetail>(`/stocks/${ticker.toUpperCase()}`) : null);

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const stock = await load((await params).ticker);
  if (!stock) return { title: 'Not found' };
  return { title: `${stock.ticker} trades by members of Congress`, alternates: { canonical: `/stocks/${stock.ticker}` } };
}

export default async function Stock({ params }: Props) {
  const stock = await load((await params).ticker);
  if (!stock) notFound();
  const { summary, prices } = stock;
  const latest = await api<TradePage>(`/trades?ticker=${stock.ticker}&pageSize=10`);
  const points = stock.members.flatMap((item) => item.points);
  const today = new Date().toISOString().slice(0, 10);
  // At least one year, so that a single recent trade is not drawn on a one-week axis.
  const from = `${[summary.firstTradedOn, daysBefore(today, 365)].sort()[0]!.slice(0, 7)}-01`;
  const [start, end] = [Date.parse(from), Date.parse(today)];
  const at = (day: string) => Number((((Date.parse(day) - start) / (end - start)) * 99).toFixed(1));
  const span = Number(today.slice(0, 4)) - Number(from.slice(0, 4));
  const years = Array.from({ length: span + 1 }, (_, index) => `${Number(from.slice(0, 4)) + index}`).filter((year, index) => (span - index) % Math.ceil(span / 6 || 1) === 0 && at(`${year}-01-01`) >= 0).map((label) => ({ at: at(`${label}-01-01`), label }));
  const traders = stock.members.map(({ member, committees, points, ...item }): Trader => ({
    id: member.id, name: member.name, seat: seat(member), committees: member.inOffice ? committees.map((name) => name.replace(/^(House|Senate) (Permanent Select |Select |Special )?Committee on (the )?/, '')) : [],
    trades: points.length, late: item.late, buys: item.buys, sells: item.sells, bought: item.buyValue, sold: item.sellValue,
    marks: [...new Map(points.map((point) => [`${at(point.on)}${point.side}`, [at(point.on), point.side] as Trader['marks'][number]])).values()],
  }));
  return (
    <>
      <section className="lead">
        <h1>{stock.name ? `${stock.name} (${stock.ticker})` : stock.ticker}</h1>
        <p className="summary">{plural(summary.members, 'member')} of Congress disclosed {plural(summary.trades, 'trade')} between {formatDate(summary.firstTradedOn)} and {formatDate(summary.lastTradedOn)}.</p>
      </section>
      <Stats items={[
        { label: 'Members', value: count(summary.members) },
        { label: 'Bought', value: summary.buys ? formatRange(summary.buyValue) : 'Nothing', note: plural(summary.buys, 'purchase') },
        { label: 'Sold', value: summary.sells ? formatRange(summary.sellValue) : 'Nothing', note: plural(summary.sells, 'sale') },
        { label: 'Disclosed after 45 days', value: summary.late ? `${count(summary.late)} of ${count(summary.trades)}` : 'None', note: 'trades' },
      ]} />
      {prices && prices.dates.length > 1
        ? <PriceChart dates={prices.dates} closes={prices.closes} days={toMonths(points, 'day')} ticker={stock.ticker} first={from} today={today} />
        : <FlowChart months={toMonths(points)} today={today} filter={{ ticker: stock.ticker }} title="Purchases and sales" note="No price history for this ticker." />}
      <WhoTraded traders={traders} years={years} ticker={stock.ticker} />
      {latest && (
        <section>
          <div className="section-head"><h2>Latest trades</h2>{latest.total > latest.trades.length && <Link href={`/trades?ticker=${stock.ticker}`}>All {count(latest.total)} trades</Link>}</div>
          <TradeTable trades={latest.trades} hide="stock" />
        </section>
      )}
    </>
  );
}
