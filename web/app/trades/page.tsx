import type { Metadata } from 'next';
import Form from 'next/form';
import Link from 'next/link';
import type { TradePage } from '@ct/api/contract';
import { TradeTable } from '@/components/trade-table';
import { api, ApiRejected } from '@/lib/api';
import { count, plural } from '@/lib/format';

export const metadata: Metadata = { title: 'Trades' };

const FIELDS = ['q', 'from', 'to', 'chamber', 'party', 'side', 'owner', 'ticker', 'member', 'minAmount', 'late', 'minDays', 'maxDays', 'report', 'sort', 'page'] as const;
type Query = Partial<Record<(typeof FIELDS)[number], string>>;

const SELECTS: { name: (typeof FIELDS)[number]; label: string; options: [string, string][] }[] = [
  { name: 'side', label: 'Type', options: [['', 'All'], ['buy', 'Purchase'], ['sell', 'Sale'], ['exchange', 'Exchange']] },
  { name: 'chamber', label: 'Chamber', options: [['', 'Both'], ['house', 'House'], ['senate', 'Senate']] },
  { name: 'party', label: 'Party', options: [['', 'All'], ['D', 'Democrat'], ['R', 'Republican'], ['I', 'Independent']] },
  { name: 'minAmount', label: 'Amount', options: [['', 'Any'], ['15001', 'Over $15K'], ['50001', 'Over $50K'], ['100001', 'Over $100K'], ['250001', 'Over $250K'], ['1000001', 'Over $1M']] },
  { name: 'late', label: 'Disclosed', options: [['', 'Any time'], ['true', 'After 45 days']] },
  { name: 'sort', label: 'Sort by', options: [['', 'Trade date'], ['filed', 'Disclosure date'], ['amount', 'Amount'], ['delay', 'Longest delay']] },
];

export default async function Trades({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const given = await searchParams;
  const query: Query = {};
  for (const field of FIELDS) {
    const value = [given[field]].flat()[0]?.trim();
    if (value) query[field] = value;
  }
  const link = (changes: Query) => `/trades?${new URLSearchParams(Object.entries({ ...query, ...changes }).filter((entry): entry is [string, string] => !!entry[1]))}`;

  let result: TradePage | null = null;
  let problem = '';
  try {
    result = await api<TradePage>(`/trades?${new URLSearchParams(query)}`);
  } catch (error) {
    if (!(error instanceof ApiRejected)) throw error;
    problem = error.message;
  }
  const pages = result ? Math.ceil(result.total / result.pageSize) : 0;
  const fixed = [query.ticker && `ticker ${query.ticker.toUpperCase()}`, query.member && (result?.trades[0]?.member.name ?? query.member), query.owner && `owner: ${query.owner}`,
    query.report && `one report${result?.trades[0]?.filedOn ? ` by ${result.trades[0].member.name}` : ''}`,
    (query.minDays || query.maxDays) && `disclosed ${query.maxDays ? `${query.minDays ?? 0} to ${query.maxDays}` : `${query.minDays} or more`} days after the trade`].filter(Boolean).join(', ');
  return (
    <>
      <h1>Trades</h1>
      <Form action="/trades" className="filters" key={JSON.stringify(query)}>
        <label>Member, company or ticker<input type="search" id="trade-q" name="q" defaultValue={query.q} minLength={2} /></label>
        {SELECTS.map((select) => (
          <label key={select.name}>{select.label}
            <select id={`trade-${select.name}`} name={select.name} defaultValue={query[select.name] ?? ''}>{select.options.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select>
          </label>
        ))}
        <label>From<input type="date" id="trade-from" name="from" defaultValue={query.from} /></label>
        <label>To<input type="date" id="trade-to" name="to" defaultValue={query.to} /></label>
        {(['ticker', 'member', 'owner', 'minDays', 'maxDays', 'report'] as const).map((name) => query[name] && <input key={name} type="hidden" name={name} value={query[name]} />)}
        <div className="actions"><button className="button primary">Apply</button>{Object.keys(query).length > 0 && <Link href="/trades">Clear</Link>}</div>
      </Form>
      {problem && <p className="empty">Those filters could not be used ({problem}).</p>}
      {result && (
        <>
          <p className="result-count" role="status">
            {plural(result.total, 'trade')}{fixed && ` (${fixed})`}{pages > 1 && `, page ${count(result.page)} of ${count(pages)}`}
          </p>
          {result.trades.length ? <TradeTable trades={result.trades} /> : <p className="empty">No trade matches these filters.</p>}
          {pages > 1 && (
            <nav className="pager" aria-label="Pages">
              {result.page > 1 && <Link className="button" href={link({ page: `${result.page - 1}` })}>Previous</Link>}
              {result.page < pages && <Link className="button" href={link({ page: `${result.page + 1}` })}>Next</Link>}
            </nav>
          )}
        </>
      )}
    </>
  );
}
