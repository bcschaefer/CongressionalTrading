import type { Database } from '@ct/database';
import type * as C from './contract.ts';

type Db = Pick<Database, 'query' | 'one'>;

// Shared SQL fragments, so every endpoint describes a member or trade the same way.
const MEMBER = `jsonb_build_object('id', m.bioguide_id, 'name', m.full_name, 'party', m.party, 'chamber', m.chamber, 'state', m.state, 'district', m.district, 'inOffice', m.in_office)`;
const TRADE = `jsonb_build_object('id', t.filing_id || '/' || t.line_no, 'member', ${MEMBER}, 'owner', t.owner, 'asset', t.asset_name, 'assetType', t.asset_type,
  'ticker', t.ticker, 'side', t.side, 'partial', t.is_partial, 'tradedOn', t.traded_on, 'dateCorrected', t.date_corrected, 'filedOn', t.disclosed_on,
  'correctedOn', case when t.disclosed_on < t.filed_on then t.filed_on end,
  'daysToDisclose', t.days_to_disclose, 'amount', jsonb_build_object('min', t.amount_min, 'max', t.amount_max), 'comment', t.comment, 'sourceUrl', t.source_url)`;
/** The STOCK Act allows at most 45 days between a trade and its disclosure. */
const LATE = `count(*) filter (where t.days_to_disclose > 45)`;
const LATE_REPORTS = `count(distinct t.filing_id) filter (where t.days_to_disclose > 45)`;
/** Sums a range. One open-ended amount makes the whole upper bound open-ended. */
const sumRange = (side: string) => `jsonb_build_object('min', coalesce(sum(t.amount_min) filter (where t.side = '${side}'), 0),
  'max', case when bool_or(t.amount_max is null) filter (where t.side = '${side}') then null else coalesce(sum(t.amount_max) filter (where t.side = '${side}'), 0) end)`;
const FLOW = `'buys', count(*) filter (where t.side = 'buy'), 'sells', count(*) filter (where t.side = 'sell'), 'late', ${LATE}, 'buyValue', ${sumRange('buy')}, 'sellValue', ${sumRange('sell')}`;
const point = (label: string) => `jsonb_build_object('on', t.traded_on, 'side', t.side, 'min', t.amount_min, 'max', t.amount_max, 'days', t.days_to_disclose, 'label', ${label})`;
const MEDIAN = `percentile_cont(0.5) within group (order by t.days_to_disclose) filter (where t.days_to_disclose >= 0)`;

export const readVersion = async (db: Db) =>
  (await db.one<{ version: string }>(`select coalesce(max(id), 0)::text as version from congress.sync_runs where finished_at is not null`))!.version;

export async function status(db: Db): Promise<C.Status> {
  const row = await db.one<{ status: C.Status }>(`
    with sources as (
      select chamber, (select max(finished_at) from congress.sync_runs where stages -> (chamber || '_read') ->> 'ok' = 'true') as at
      from (values ('house'), ('senate')) as c (chamber)),
    last as (select * from congress.sync_runs where finished_at is not null order by id desc limit 1),
    coverage as (
      select chamber, kind, count(*) as filings, count(*) filter (where status in ('parsed', 'empty')) as read, count(*) filter (where status = 'scanned') as scanned,
        count(*) filter (where status = 'withdrawn') as withdrawn, count(*) filter (where status in ('pending', 'failed')) as unread, max(filed_on) as newest
      from congress.filings where bioguide_id is not null group by 1, 2)
    select jsonb_build_object(
      'sources', (select jsonb_agg(jsonb_build_object('chamber', chamber, 'updatedAt', at) order by chamber) from sources),
      'lastRun', (select jsonb_build_object('status', status, 'startedAt', started_at, 'failedStages',
          coalesce((select jsonb_agg(key) from jsonb_each(stages) where value ->> 'ok' = 'false'), '[]')) from last),
      'coverage', coalesce((select jsonb_agg(jsonb_build_object('chamber', chamber, 'kind', kind, 'filings', filings, 'read', read, 'scanned', scanned,
          'withdrawn', withdrawn, 'unread', unread, 'newestFiling', newest) order by chamber, kind desc) from coverage), '[]')) as status`);
  return row!.status;
}

export async function overview(db: Db): Promise<C.Overview> {
  const row = await db.one<{ overview: C.Overview }>(`
    with recent as (select * from congress.trades where traded_on > current_date - 365),
    months as (
      select date_trunc('month', t.traded_on)::date as month, jsonb_build_object('month', date_trunc('month', t.traded_on)::date, ${FLOW}) as item
      from congress.trades t where t.traded_on >= '2014-01-01' group by 1),
    shares as (
      select m.last_name, m.first_name, jsonb_build_object('member', ${MEMBER}, 'known', count(t.days_to_disclose), 'late', ${LATE},
          'lateReports', ${LATE_REPORTS},
          'scannedReports', (select count(*) from congress.filings f where f.bioguide_id = m.bioguide_id and f.kind = 'ptr' and f.status = 'scanned')) as item
      from congress.trades t join congress.members m using (bioguide_id)
      where m.in_office and t.traded_on > current_date - 1096 group by m.bioguide_id having count(t.days_to_disclose) >= 20),
    reports as (select t.filing_id, t.bioguide_id, t.filed_on, t.source_url from congress.trades t where t.filed_on is not null group by 1, 2, 3, 4 order by t.filed_on desc, t.filing_id limit 12),
    latest as (
      select r.filed_on, r.filing_id, jsonb_build_object('id', r.filing_id, 'member', ${MEMBER}, 'filedOn', r.filed_on, 'sourceUrl', r.source_url,
          'summary', (select jsonb_build_object('trades', count(*), 'longestDays', max(t.days_to_disclose), ${FLOW}) from congress.trades t where t.filing_id = r.filing_id),
          'assets', (select jsonb_agg(name) from (select coalesce(t.ticker, t.asset_name) as name from congress.trades t where t.filing_id = r.filing_id group by 1 order by max(t.amount_min) desc, 1 limit 4) as largest)) as item
      from reports r join congress.members m using (bioguide_id))
    select jsonb_build_object(
      'totals', (select jsonb_build_object('trades', count(*), 'members', count(distinct bioguide_id), 'tickers', count(distinct ticker), 'since', min(traded_on),
          'scannedReports', (select count(*) from congress.filings where status = 'scanned' and kind = 'ptr' and bioguide_id is not null)) from congress.trades),
      'lastYear', (select jsonb_build_object('trades', count(*), 'members', count(distinct t.bioguide_id), 'late', ${LATE}, 'medianDays', ${MEDIAN},
          'lateMembers', count(distinct t.bioguide_id) filter (where t.days_to_disclose > 45)) from recent t),
      'months', coalesce((select jsonb_agg(item order by month) from months), '[]'),
      'lateShare', coalesce((select jsonb_agg(item order by last_name, first_name) from shares), '[]'),
      'latest', coalesce((select jsonb_agg(item order by filed_on desc, filing_id) from latest), '[]')) as overview`);
  return { ...row!.overview, waits: await waits(db) };
}

const WAITS = [[0, 30], [31, 45], [46, 90], [91, 365], [366, null]] as const;

/** Of one member, or of everyone. Options and bonds are not compared: their value does not simply follow the stock. */
/** Every trade, with `edge`: how far it was ahead of the S&P 500 after 90 days, in points. Null if that cannot be said. */
const SCORED = `
    own as materialized (
      select t.bioguide_id, t.ticker, t.traded_on, t.side, t.days_to_disclose,
        t.ticker is not null and t.side in ('buy', 'sell') and not t.date_corrected and t.traded_on <= current_date - 90
          and coalesce(t.asset_type, '') !~* '^(OP|CS|GS)$|option|bond' as comparable
      from congress.trades t where $1::text is null or t.bioguide_id = $1),
    days as materialized (select distinct ticker, traded_on from own where comparable),
    -- width_bucket finds the last trading day on or before a date in a sorted array.
    moves as materialized (
      select d.ticker, d.traded_on, (p.closes[p1.i] / p.closes[p0.i] - s.closes[s1.i] / s.closes[s0.i])::float8 * 100 as edge
      from days d join congress.prices p on p.ticker = d.ticker and p.status = 'ok' join congress.prices s on s.ticker = 'SPY' and s.status = 'ok'
      cross join lateral (select width_bucket(d.traded_on, p.dates) as i) p0 cross join lateral (select width_bucket(d.traded_on + 90, p.dates) as i) p1
      cross join lateral (select width_bucket(d.traded_on, s.dates) as i) s0 cross join lateral (select width_bucket(d.traded_on + 90, s.dates) as i) s1
      where p.dates[p0.i] >= d.traded_on - 7 and p.dates[p1.i] >= d.traded_on + 83 and s.dates[s0.i] >= d.traded_on - 7 and s.dates[s1.i] >= d.traded_on + 83),
    scored as (select o.*, case when o.side = 'buy' then m.edge else -m.edge end as edge from own o left join moves m on o.comparable and m.ticker = o.ticker and m.traded_on = o.traded_on)`;
const RESULT = `count(edge) as compared, count(*) filter (where edge > 0) as ahead, round((percentile_cont(0.5) within group (order by edge))::numeric, 1)::float8 as edge`;

export async function waits(db: Db, member: string | null = null): Promise<C.Waits> {
  const rows = await db.query<{ bin: number; is_total: boolean; trades: number; compared: number; ahead: number; edge: number | null }>(`
    with ${SCORED},
    binned as (select edge, case ${WAITS.map(([from, to], index) => `when days_to_disclose between ${from} and ${to ?? 1_000_000} then ${index}`).join(' ')} else ${WAITS.length} end as bin from scored)
    select coalesce(bin, -1) as bin, grouping(bin) = 1 as is_total, count(*) as trades, ${RESULT} from binned group by grouping sets ((bin), ())`, [member]);
  const group = (from: number | null, to: number | null, row = rows.find(({ bin, is_total }) => !is_total && bin === (from === null ? WAITS.length : WAITS.findIndex((wait) => wait[0] === from)))): C.WaitGroup =>
    ({ from, to, trades: row?.trades ?? 0, compared: row?.compared ?? 0, ahead: row?.ahead ?? 0, edge: row?.edge ?? null });
  return { total: group(null, null, rows.find((row) => row.is_total)), groups: [...WAITS.map(([from, to]) => group(from, to)), group(null, null)] };
}

export type TradeFilters = {
  from?: string; to?: string; chamber?: string; party?: string; side?: string; owner?: string; ticker?: string; member?: string; report?: string;
  minAmount?: number; late?: boolean; minDays?: number; maxDays?: number; q?: string; sort: 'traded' | 'filed' | 'amount' | 'delay'; order: 'asc' | 'desc'; page: number; pageSize: number;
};

const SORTS = { traded: 't.traded_on', filed: 't.disclosed_on', amount: 't.amount_mid', delay: 't.days_to_disclose' } as const;

export async function trades(db: Db, filters: TradeFilters): Promise<C.TradePage> {
  const values: unknown[] = [];
  const where: string[] = [];
  const add = (sql: string, value: unknown) => where.push(sql.replaceAll('?', `$${values.push(value)}`));
  if (filters.from) add('t.traded_on >= ?', filters.from);
  if (filters.to) add('t.traded_on <= ?', filters.to);
  if (filters.chamber) add('m.chamber = ?', filters.chamber);
  if (filters.party) add('m.party = ?', filters.party);
  if (filters.side) add('t.side = ?', filters.side);
  if (filters.owner) add('t.owner = ?', filters.owner);
  if (filters.report) add('t.filing_id = ?', filters.report);
  if (filters.ticker) add('t.ticker = ?', filters.ticker);
  if (filters.member) add('t.bioguide_id = ?', filters.member);
  if (filters.minAmount) add('t.amount_min >= ?', filters.minAmount);
  if (filters.late) where.push('t.days_to_disclose > 45');
  if (filters.minDays !== undefined) add('t.days_to_disclose >= ?', filters.minDays);
  if (filters.maxDays !== undefined) add('t.days_to_disclose <= ?', filters.maxDays);
  if (filters.q) add(`(m.full_name ilike ? or t.asset_name ilike ? or t.ticker ilike ?)`, `%${filters.q.replace(/[%_\\]/g, '\\$&')}%`);
  const condition = where.length ? `where ${where.join(' and ')}` : '';
  const order = `${SORTS[filters.sort]} ${filters.order} nulls last, t.filing_id, t.line_no`;
  const rows = await db.query<{ total: number; items: C.Trade[] }>(
    `with matching as (select t.*, row_number() over (order by ${order}) as position from congress.trades t join congress.members m using (bioguide_id) ${condition}),
     page as (select * from matching order by position limit $${values.push(filters.pageSize)} offset $${values.push((filters.page - 1) * filters.pageSize)})
     select (select count(*) from matching) as total,
       coalesce((select jsonb_agg(${TRADE} order by t.position) from page t join congress.members m using (bioguide_id)), '[]') as items`,
    values
  );
  return { total: rows[0]!.total, page: filters.page, pageSize: filters.pageSize, trades: rows[0]!.items };
}

/**
 * Each member's trades against the market, by the same rules as on the member's
 * page. A few lucky trades, one big day, or one trade repeated in several
 * accounts say little, so `edge` needs 20 different trades on 10 days.
 */
async function againstMarket(db: Db) {
  const rows = await db.query<{ id: string; compared: number; ahead: number; edge: number | null; enough: boolean }>(`
    with ${SCORED}
    select bioguide_id as id, ${RESULT}, count(distinct (ticker, traded_on, side)) filter (where edge is not null) >= 20 and count(distinct traded_on) filter (where edge is not null) >= 10 as enough
    from scored group by 1`, [null]);
  return new Map(rows.map(({ id, enough, edge, ...row }) => [id, { ...row, edge: enough ? edge : null }]));
}

export async function members(db: Db): Promise<C.MemberSummary[]> {
  const market = await againstMarket(db);
  const rows = await db.query<{ item: Omit<C.MemberSummary, 'market'> }>(`
    with activity as (
      select t.bioguide_id, count(*) as trades, count(*) filter (where t.side = 'buy') as buys, count(*) filter (where t.side = 'sell') as sells, ${LATE} as late, max(t.traded_on) as last
      from congress.trades t group by 1),
    scans as (select bioguide_id, count(*) as n from congress.filings where status = 'scanned' and kind = 'ptr' group by 1),
    -- An old figure is not shown once a newer report lists nothing with a value.
    worth as (
      select * from (select distinct on (bioguide_id) * from congress.net_worth order by bioguide_id, covers_year desc) newest
      where not exists (select 1 from congress.filings f where f.bioguide_id = newest.bioguide_id and f.kind = 'annual' and f.status = 'empty' and f.superseded_by is null and f.covers_year > newest.covers_year))
    select ${MEMBER} || jsonb_build_object('trades', coalesce(a.trades, 0), 'buys', coalesce(a.buys, 0), 'sells', coalesce(a.sells, 0), 'late', coalesce(a.late, 0),
      'lastTradedOn', a.last, 'scannedReports', coalesce(s.n, 0),
      'netWorth', case when w.covers_year is not null then jsonb_build_object('year', w.covers_year, 'estimate', w.net_estimate) end) as item
    from congress.members m left join activity a using (bioguide_id) left join scans s using (bioguide_id) left join worth w using (bioguide_id)
    where m.in_office or a.trades > 0 order by m.last_name, m.first_name`);
  return rows.map(({ item }) => ({ ...item, market: market.get(item.id) ?? { compared: 0, ahead: 0, edge: null } }));
}

export async function member(db: Db, id: string): Promise<C.MemberDetail | null> {
  const row = await db.one<{ detail: C.MemberDetail }>(`
    with own as (select * from congress.trades where bioguide_id = $1),
    tickers as (
      select jsonb_build_object('ticker', t.ticker, 'name', max(p.name), 'members', 1, 'lastTradedOn', max(t.traded_on), ${FLOW}) as item, count(*) as n
      from own t left join congress.prices p using (ticker) where t.ticker is not null group by t.ticker order by n desc limit 15)
    select jsonb_build_object(
      'member', ${MEMBER} || jsonb_build_object('tookOffice', m.first_took_office, 'leftOffice', m.left_office),
      'committees', coalesce((select jsonb_agg(jsonb_build_object('id', c.committee_id, 'name', c.name, 'title', s.title) order by s.title nulls last, c.name)
          from congress.committee_members s join congress.committees c using (committee_id) where s.bioguide_id = m.bioguide_id), '[]'),
      'summary', (select jsonb_build_object('trades', count(*), 'lateReports', ${LATE_REPORTS}, 'medianDays', ${MEDIAN}, 'firstTradedOn', min(t.traded_on), 'lastTradedOn', max(t.traded_on), ${FLOW}) from own t)
          || jsonb_build_object('chamberMedianDays', (select ${MEDIAN} from congress.trades t join congress.members peer using (bioguide_id) where peer.chamber = m.chamber)),
      'tickers', coalesce((select jsonb_agg(item order by n desc) from tickers), '[]'),
      'points', coalesce((select jsonb_agg(${point('coalesce(t.ticker, t.asset_name)')} order by t.traded_on, t.filing_id, t.line_no) from own t), '[]'),
      'netWorth', coalesce((select jsonb_agg(jsonb_build_object('year', covers_year,
          'estimate', jsonb_build_object('assets', assets_estimate, 'debts', liabilities_estimate, 'net', net_estimate),
          'lowest', assets_min - liabilities_max, 'highest', assets_max - liabilities_min,
          'openEnded', has_open_ended, 'filedOn', filed_on, 'sourceUrl', source_url) order by covers_year) from congress.net_worth where bioguide_id = m.bioguide_id), '[]'),
      'emptyYears', coalesce((select jsonb_agg(distinct f.covers_year order by f.covers_year) from congress.filings f where f.bioguide_id = m.bioguide_id and f.kind = 'annual' and f.status = 'empty'
          and f.superseded_by is null and f.covers_year is not null and not exists (select 1 from congress.net_worth w where w.bioguide_id = f.bioguide_id and w.covers_year = f.covers_year)), '[]'),
      'scannedReports', coalesce((select jsonb_agg(jsonb_build_object('filedOn', filed_on, 'kind', kind, 'sourceUrl', source_url) order by filed_on desc)
          from congress.filings where bioguide_id = m.bioguide_id and status = 'scanned'), '[]')) as detail
    from congress.members m where m.bioguide_id = $1`, [id]);
  return row ? { ...row.detail, waits: await waits(db, id) } : null;
}

/** Trades overlapping with committee work. The rules are in the database view, so everyone who uses the data gets the same answer. */
export async function overlaps(db: Db, id: string): Promise<C.Overlaps> {
  const row = await db.one<{ result: C.Overlaps }>(`
    with own as materialized (select * from congress.committee_overlaps where bioguide_id = $1),
    linked as (select o.committee_id, o.industry, i.label, regexp_replace(c.name, '^(House|Senate) Committee on (the )?', '') as committee
      from (select distinct committee_id, industry from own) o join congress.industries i using (industry) join congress.committees c using (committee_id)),
    items as (
      select t.traded_on, t.filing_id, t.line_no, jsonb_build_object('trade', ${TRADE}, 'industry', max(l.label), 'earlierTrades', t.earlier_trades,
          'committees', jsonb_agg(jsonb_build_object('id', l.committee_id, 'name', l.committee) order by l.committee),
          'facts', array_remove(array[case when t.is_first then 'first' end, case when t.is_largest then 'largest' end, case when t.is_late then 'late' end], null)) as item
      from own t join linked l using (committee_id, industry) join congress.members m using (bioguide_id)
      group by t.filing_id, t.line_no, t.owner, t.asset_name, t.asset_type, t.ticker, t.side, t.is_partial, t.traded_on, t.date_corrected, t.disclosed_on, t.filed_on,
        t.days_to_disclose, t.amount_min, t.amount_max, t.comment, t.source_url, t.earlier_trades, t.is_first, t.is_largest, t.is_late, m.bioguide_id),
    peers as (
      select l.committee, l.label, (select count(distinct bioguide_id) from congress.committee_service s where s.committee_id = l.committee_id) as served,
        (select count(distinct bioguide_id) from congress.committee_trades t where t.committee_id = l.committee_id and t.industry = l.industry) as traded
      from linked l)
    select jsonb_build_object(
      'inOverseen', (select count(distinct (filing_id, line_no)) from congress.committee_trades where bioguide_id = $1),
      'total', (select count(*) from items),
      'overlaps', coalesce((select jsonb_agg(item order by traded_on desc, filing_id, line_no) from (select * from items order by traded_on desc, filing_id, line_no limit 200) as newest), '[]'),
      'peers', coalesce((select jsonb_agg(jsonb_build_object('committee', committee, 'industry', label, 'served', served, 'traded', traded) order by committee, label) from peers), '[]')) as result`, [id]);
  return row!.result;
}

export async function oversight(db: Db): Promise<C.Oversight> {
  const row = await db.one<{ result: C.Oversight }>(`
    select jsonb_build_object('since', (select min(listed_on) from congress.committee_versions where usable),
      'industries', coalesce((select jsonb_agg(jsonb_build_object('label', i.label,
          'companies', (select jsonb_agg(jsonb_build_object('ticker', p.ticker, 'name', p.company) order by p.company) from congress.companies p where p.industry = i.industry),
          'committees', (select jsonb_agg(jsonb_build_object('name', coalesce(c.name, o.committee_id), 'ruleText', o.rule_text, 'sourceUrl', o.source_url) order by c.name)
            from congress.committee_industries o left join congress.committees c using (committee_id) where o.industry = i.industry)) order by i.label) from congress.industries i), '[]')) as result`);
  return row!.result;
}

export async function holdings(db: Db, id: string, year: number): Promise<C.Holdings | null> {
  // "Account > Asset" is cut to the asset: account names can contain the names of relatives.
  // Homes are shown without their house number.
  const row = await db.one<{ detail: C.Holdings }>(`
    with traded as (select ticker, count(*) as n from congress.trades where bioguide_id = $1 and ticker is not null group by 1)
    select jsonb_build_object('year', w.covers_year, 'sourceUrl', w.source_url, 'filedOn', w.filed_on,
      'holdings', (select jsonb_agg(jsonb_build_object('name', case when h.category = 'Real estate' and h.name ~* '\\m(home|house|residence)\\M'
            then regexp_replace(regexp_replace(h.name, '^.* > ', ''), '^\\d+[A-Za-z]? +(?=[A-Z])', '') else regexp_replace(h.name, '^.* > ', '') end, 'kind', h.kind, 'trades', coalesce(t.n, 0),
          'category', case when h.category = 'Other' and h.asset_type is null then 'Type not stated' else h.category end, 'owner', h.owner, 'ticker', h.ticker,
          'value', jsonb_build_object('min', h.value_min, 'max', h.value_max)) order by h.value_min desc, h.line_no) from congress.holdings h left join traded t using (ticker) where h.filing_id = w.filing_id)) as detail
    from congress.net_worth w where w.bioguide_id = $1 and w.covers_year = $2`, [id, year]);
  return row?.detail ?? null;
}

const POSITIONS = { Y: 'yea', N: 'nay', P: 'present', A: 'absent' } as const;

export async function votes(db: Db, id: string): Promise<C.Votes> {
  const rows = await db.query<Omit<C.Vote, 'position'> & { code: keyof typeof POSITIONS; total: number; missed: number }>(`
    with latest as (select * from congress.member_votes where bioguide_id = $1 order by congress desc limit 1)
    select r.congress, r.chamber, r.number, r.held_on as date, r.bill, r.question, r.description, r.result, r.yeas, r.nays, substr(l.positions, r.number, 1) as code,
      length(replace(l.positions, '-', '')) as total, length(l.positions) - length(replace(l.positions, 'A', '')) as missed
    from latest l join congress.rollcalls r using (congress, chamber)
    where substr(l.positions, r.number, 1) in ('Y', 'N', 'P', 'A') order by r.number desc limit 200`, [id]);
  return { total: rows[0]?.total ?? 0, missed: rows[0]?.missed ?? 0, votes: rows.map(({ code, total: _total, missed: _missed, ...vote }) => ({ ...vote, position: POSITIONS[code] })) };
}

export async function stocks(db: Db): Promise<C.TickerFlow[]> {
  const rows = await db.query<{ item: C.TickerFlow }>(`
    select jsonb_build_object('ticker', t.ticker, 'name', max(p.name), 'members', count(distinct t.bioguide_id), 'lastTradedOn', max(t.traded_on), ${FLOW}) as item
    from congress.trades t left join congress.prices p using (ticker) where t.ticker is not null group by t.ticker order by count(*) desc`);
  return rows.map((row) => row.item);
}

export async function stock(db: Db, ticker: string): Promise<C.StockDetail | null> {
  const row = await db.one<{ detail: C.StockDetail }>(`
    with own as (select * from congress.trades where ticker = $1),
    people as (
      select jsonb_build_object('member', ${MEMBER}, 'lastTradedOn', max(t.traded_on), ${FLOW},
          'committees', coalesce((select jsonb_agg(c.name order by c.name) from congress.committee_members s join congress.committees c using (committee_id) where s.bioguide_id = m.bioguide_id), '[]'),
          'points', jsonb_agg(${point('m.full_name')} order by t.traded_on, t.filing_id, t.line_no)) as item, count(*) as n
      from own t join congress.members m using (bioguide_id) group by m.bioguide_id)
    select jsonb_build_object('ticker', $1::text, 'name', (select name from congress.prices where ticker = $1),
      'summary', (select jsonb_build_object('trades', count(*), 'members', count(distinct t.bioguide_id), 'firstTradedOn', min(t.traded_on), 'lastTradedOn', max(t.traded_on), ${FLOW}) from own t),
      'members', (select jsonb_agg(item order by n desc) from people),
      'prices', (select jsonb_build_object('dates', dates, 'closes', closes, 'refreshedAt', refreshed_at) from congress.prices where ticker = $1 and status = 'ok')) as detail
    where exists (select 1 from own)`, [ticker]);
  return row?.detail ?? null;
}

export async function search(db: Db, q: string): Promise<C.SearchResults> {
  const like = `%${q.replace(/[%_\\]/g, '\\$&')}%`;
  const row = await db.one<{ results: C.SearchResults }>(`
    with people as (select m.*, exists (select 1 from congress.trades t where t.bioguide_id = m.bioguide_id) as trades from congress.members m
      where m.full_name ilike $1 or concat_ws(' ', m.nickname, m.last_name) ilike $1 or concat_ws(' ', m.first_name, m.last_name) ilike $1
      order by m.in_office desc, trades desc, m.last_name limit 8),
    symbols as (
      select t.ticker, max(p.name) as name, count(*) as trades from congress.trades t left join congress.prices p using (ticker)
      where t.ticker ilike $1 or p.name ilike $1 group by t.ticker order by t.ticker = upper($2) desc, t.ticker ilike $2 || '%' desc, count(*) desc limit 8)
    select jsonb_build_object('members', coalesce((select jsonb_agg(${MEMBER}) from people m), '[]'),
      'stocks', coalesce((select jsonb_agg(jsonb_build_object('ticker', ticker, 'name', name, 'trades', trades)) from symbols), '[]')) as results`, [like, q]);
  return row!.results;
}
