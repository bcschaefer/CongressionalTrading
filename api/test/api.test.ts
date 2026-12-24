import { Database } from '@ct/database';
import { startTestDatabase } from '@ct/database/testing';
import { afterAll, afterEach, beforeAll, describe, expect, test } from 'vitest';
import { createApp } from '../src/create-app.ts';
import { member, members, overlaps, waits } from '../src/queries.ts';
import type { Holdings, MemberDetail, Oversight, Overlaps, Overview, Status, StockDetail, TradePage } from '../src/contract.ts';

let server: Awaited<ReturnType<typeof startTestDatabase>>;
let db: Database;
let app: ReturnType<typeof createApp>;
const daysAgo = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10);

beforeAll(async () => {
  server = await startTestDatabase();
  db = new Database(server.url);
  await db.query(`insert into congress.members (bioguide_id, first_name, last_name, full_name, party, chamber, state, district, in_office, first_took_office) values
    ('A000001', 'Ada', 'Example', 'Ada Example', 'D', 'house', 'CA', 1, true, '2015-01-03'), ('B000002', 'Bo', 'Sample', 'Bo Sample', 'R', 'senate', 'TX', null, true, '2019-01-03')`);
  const filing = `insert into congress.filings (id, chamber, doc_id, kind, filed_on, filer_first, filer_last, bioguide_id, format, status, source_url, superseded_by, covers_year) values `;
  await db.query(`${filing}
    ('house:2', 'house', '2', 'ptr', '${daysAgo(10)}', 'Ada', 'Example', 'A000001', 'electronic', 'parsed', 'https://example.org/2', null, null),
    ('house:1', 'house', '1', 'ptr', '${daysAgo(20)}', 'Ada', 'Example', 'A000001', 'electronic', 'parsed', 'https://example.org/1', 'house:2', null),
    ('house:3', 'house', '3', 'ptr', '${daysAgo(20)}', 'Not', 'Amember', null, 'electronic', 'parsed', 'https://example.org/3', null, null),
    ('house:4', 'house', '4', 'ptr', '${daysAgo(20)}', 'Ada', 'Example', 'A000001', 'scanned', 'scanned', 'https://example.org/4', null, null),
    ('senate:1', 'senate', '1', 'ptr', '${daysAgo(5)}', 'Bo', 'Sample', 'B000002', 'electronic', 'parsed', 'https://example.org/5', null, null),
    ('house:9', 'house', '9', 'annual', '${daysAgo(100)}', 'Ada', 'Example', 'A000001', 'electronic', 'parsed', 'https://example.org/9', null, 2025)`);
  await db.query(`insert into congress.transactions (filing_id, line_no, owner, asset_name, ticker, side, traded_on, amount_min, amount_max, is_active) values
    ('house:1', 1, 'self', 'Example Corp', 'EXMP', 'buy', '${daysAgo(30)}', 1001, 15000, true),
    ('house:2', 1, 'self', 'Example Corp', 'EXMP', 'buy', '${daysAgo(30)}', 15001, 50000, true),
    ('house:2', 2, 'spouse', '100% Sample_Fund', null, 'sell', '${daysAgo(55)}', 1001, 15000, true),
    ('house:2', 3, 'self', 'Withdrawn', 'GONE', 'sell', '${daysAgo(30)}', 1001, 15000, false),
    ('house:3', 1, 'self', 'Example Corp', 'EXMP', 'buy', '${daysAgo(30)}', 1001, 15000, true),
    ('senate:1', 1, 'joint', 'Example Corp', 'EXMP', 'sell', '${daysAgo(51)}', 50000001, null, true)`);
  await db.query(`insert into congress.holdings (filing_id, line_no, kind, name, asset_type, category, owner, ticker, value_min, value_max) values
    ('house:9', 1, 'asset', 'Example Fund', 'MF', 'Funds', 'self', null, 100001, 250000), ('house:9', 2, 'liability', 'Example Bank', null, 'Liability', 'self', null, 15001, 50000),
    ('house:9', 3, 'asset', 'Kim IRA > Example Corp', 'ST', 'Stocks', 'dependent', 'EXMP', 1001, 15000), ('house:9', 4, 'asset', 'Unclear item', null, 'Other', 'self', null, 0, 0)`);
  await db.query(`insert into congress.prices (ticker, dates, closes, name, status) values ('EXMP', '{2026-01-02,2026-01-05}', '{10.5,11}', 'Example Corporation', 'ok')`);
  await db.query(`insert into congress.sync_runs (command, finished_at, status, stages) values
    ('sync', '2026-12-01T10:00:00Z', 'ok', '{"house_read":{"ok":true},"senate_read":{"ok":true}}'),
    ('sync', '2026-12-20T10:00:00Z', 'partial', '{"house_read":{"ok":true},"senate_list":{"ok":false,"error":"HTTP 503"}}')`);
  app = createApp(db);
}, 60_000);
afterAll(async () => {
  await db.close();
  await server.stop();
});

const get = async <T>(path: string, status = 200): Promise<T> => {
  const response = await app.request(`/v1${path}`);
  expect(response.status, path).toBe(status);
  return response.json() as Promise<T>;
};

test('a failing Senate sync is not hidden by a working House sync', async () => {
  const status = await get<Status>('/status');
  expect(status.sources.map((source) => [source.chamber, source.updatedAt?.slice(0, 10)])).toEqual([['house', '2026-12-20'], ['senate', '2026-12-01']]);
  expect(status.lastRun).toMatchObject({ status: 'partial', failedStages: ['senate_list'] });
});

describe('what counts as a trade', () => {
  test('superseded reports, withdrawn rows and non-members are left out', async () => {
    const page = await get<TradePage>('/trades?sort=traded');
    expect(page.trades.map((trade) => trade.id)).toEqual(['house:2/1', 'senate:1/1', 'house:2/2']);
    expect(page.total).toBe(3);
  });

  test('a disclosure 45 days after the trade is on time, and 46 is late', async () => {
    const late = await get<TradePage>('/trades?late=true');
    expect(late.trades.map((trade) => [trade.id, trade.daysToDisclose])).toEqual([['senate:1/1', 46]]);
    const { lastYear, latest } = await get<Overview>('/overview');
    expect(latest.map((report) => [report.id, report.summary.trades, report.summary.longestDays, report.assets])).toEqual([['senate:1', 1, 46, ['EXMP']], ['house:2', 2, 45, ['EXMP', '100% Sample_Fund']]]);
    expect((await get<TradePage>('/trades?report=house:2')).total).toBe(2);
    expect(lastYear).toMatchObject({ trades: 3, members: 2, late: 1, lateMembers: 1 });
  });

  test('an open-ended amount makes the total open-ended', async () => {
    const stock = await get<StockDetail>('/stocks/exmp');
    expect(stock.summary).toMatchObject({ trades: 2, members: 2, buyValue: { min: 15001, max: 50000 }, sellValue: { min: 50000001, max: null } });
    expect(stock.prices).toMatchObject({ dates: ['2026-01-02', '2026-01-05'], closes: [10.5, 11] });
  });

  test('net worth is the middle of each range, assets minus debts', async () => {
    const detail = await get<MemberDetail>('/members/A000001');
    expect(detail.netWorth[0]).toMatchObject({ year: 2025, estimate: { assets: 183001, debts: 32500, net: 150500 }, lowest: 51002, highest: 249999, openEnded: false });
    expect(detail.emptyYears).toEqual([]);
    expect(detail.scannedReports).toHaveLength(1);
    expect(detail.points).toHaveLength(2);
    expect(detail.summary).toMatchObject({ medianDays: 32.5, chamberMedianDays: 32.5, late: 0 });
  });

  test('an old net worth is not shown once a newer report lists nothing', async () => {
    const ada = async () => (await members(db)).find((member) => member.id === 'A000001')!.netWorth;
    expect(await ada()).toEqual({ year: 2025, estimate: 150500 });
    await db.query(`insert into congress.filings (id, chamber, doc_id, kind, filed_on, filer_first, filer_last, bioguide_id, format, status, source_url, covers_year)
      values ('house:10', 'house', '10', 'annual', '${daysAgo(3)}', 'Ada', 'Example', 'A000001', 'electronic', 'empty', 'https://example.org/10', 2026)`);
    expect(await ada()).toBeNull();
    expect((await member(db, 'A000001'))!.emptyYears).toEqual([2026]);
    await db.query(`delete from congress.filings where id = 'house:10'`);
  });

  test('holdings hide account names and count the trades in the same ticker', async () => {
    const report = await get<Holdings>('/members/A000001/holdings/2025');
    expect(report.holdings.map((item) => [item.name, item.category, item.ticker, item.trades])).toEqual([
      ['Example Fund', 'Funds', null, 0], ['Example Bank', 'Liability', null, 0], ['Example Corp', 'Stocks', 'EXMP', 1], ['Unclear item', 'Type not stated', null, 0]]);
  });

  test('waits: a correction keeps the first date, and nobody is late because of a guess', async () => {
    const [bo] = await db.query<{ days: number }>(`select days_to_disclose as days from congress.trades where filing_id = 'senate:1'`);
    expect(bo!.days).toBe(46);
    const change = (sql: string) => db.query(`update congress.transactions set ${sql} where filing_id = 'senate:1'`);
    const read = async () => (await db.query<{ first: string; days: number | null }>(`select disclosed_on as first, days_to_disclose as days from congress.trades where filing_id = 'senate:1'`))[0]!;
    await change(`first_filed_on = '${daysAgo(20)}'`);
    expect(await read()).toEqual({ first: daysAgo(20), days: 31 });
    await change('first_filed_on = null, date_corrected = true');
    expect((await read()).days).toBeNull();
    await change('date_corrected = false');
    await db.query(`update congress.filings set amendment_number = 1 where id = 'senate:1'`);
    expect((await read()).days).toBeNull();
    await db.query(`update congress.filings set amendment_number = 0 where id = 'senate:1'`);
    expect((await read()).days).toBe(46);
  });
});

test('performance: a purchase is ahead when the stock beats the market, a sale when it trails', async () => {
  const series = (from: number, to: number) => `array['${daysAgo(300)}', '${daysAgo(210)}']::date[], array[${from}, ${to}]::real[]`;
  await db.query(`insert into congress.prices (ticker, dates, closes, status) values ('SPY', ${series(100, 110)}, 'ok'), ('UPUP', ${series(10, 13)}, 'ok')`);
  await db.query(`insert into congress.transactions (filing_id, line_no, owner, asset_name, asset_type, ticker, side, traded_on, amount_min, is_active) values
    ('house:2', 91, 'self', 'Up', 'ST', 'UPUP', 'buy', '${daysAgo(300)}', 1001, true), ('house:2', 92, 'self', 'Up', 'ST', 'UPUP', 'sell', '${daysAgo(300)}', 1001, true),
    ('house:2', 93, 'self', 'Up call', 'OP', 'UPUP', 'buy', '${daysAgo(300)}', 1001, true)`);
  const { total, groups } = await waits(db, 'A000001');
  expect(groups.map((group) => group.trades)).toEqual([1, 1, 0, 3, 0, 0]);
  expect(groups[3]).toEqual({ from: 91, to: 365, trades: 3, compared: 2, ahead: 1, edge: 0 });
  expect(total).toMatchObject({ trades: 5, compared: 2 });
  await db.query(`delete from congress.transactions where line_no > 90`);
});

test('performance per member needs 20 different trades on 10 days', async () => {
  // UPUP and SPY have prices on the first and the last of these days, and on each day in between.
  const line = (from: number, to: number) => `(select array_agg((date '${daysAgo(320)}' + n)::date order by n) from generate_series(0, 200) n), (select array_agg((${from} + (${to} - ${from}) * n / 200.0)::real order by n) from generate_series(0, 200) n)`;
  await db.query(`update congress.prices p set dates = x.dates, closes = x.closes from (select 'SPY' as ticker, x.* from (select ${line(100, 100)}) x(dates, closes) union all select 'UPUP', x.* from (select ${line(100, 300)}) x(dates, closes)) x where p.ticker = x.ticker`);
  const ada = async () => (await members(db)).find((item) => item.id === 'A000001')!.market;
  const buy = (first: number, trades: number, days: number, accounts = 1) => db.query(`insert into congress.transactions (filing_id, line_no, owner, asset_name, asset_type, ticker, side, traded_on, amount_min, is_active)
    select 'house:2', ${first} + n, 'self', 'Up', 'ST', 'UPUP', case when n / ${accounts} % 20 < 10 then 'buy' else 'sell' end, date '${daysAgo(310)}' + (n / ${accounts} % ${days}), 1001, true from generate_series(0, ${trades - 1}) n`);
  await buy(100, 19, 10);
  expect(await ada()).toEqual({ compared: 19, ahead: 10, edge: null });
  await buy(200, 40, 1, 40);
  expect((await ada()).edge).toBeNull(); // 40 accounts, one trade
  await buy(300, 20, 10);
  expect(await ada()).toMatchObject({ compared: 79, ahead: 60 });
  expect((await ada()).edge).toBeGreaterThan(0);
  expect((await waits(db, 'A000001')).total).toMatchObject(await ada());
  await db.query(`delete from congress.transactions where line_no >= 100`);
  expect(await ada()).toEqual({ compared: 0, ahead: 0, edge: null });
});

describe('trades overlapping with committee work', () => {
  const first = daysAgo(500);
  beforeAll(async () => {
    await db.query(`insert into congress.members (bioguide_id, first_name, last_name, full_name, party, chamber, state, in_office, first_took_office) values ('C000003', 'Cy', 'Instance', 'Cy Instance', 'I', 'senate', 'ME', true, '2013-01-03')`);
    await db.query(`insert into congress.filings (id, chamber, doc_id, kind, filed_on, filer_first, filer_last, bioguide_id, format, status, source_url) values
      ('senate:c1', 'senate', 'c1', 'ptr', '${daysAgo(35)}', 'Cy', 'Instance', 'C000003', 'electronic', 'parsed', 'https://example.org/c1')`);
    await db.query(`insert into congress.industries values ('defense', 'defense contractors')`);
    await db.query(`insert into congress.companies values ('ARMR', 'Armor Works', 'defense', 'armor works', null), ('SHLD', 'Shield', 'defense', 'shield', null)`);
    await db.query(`insert into congress.committees values ('SSAS', 'Senate Committee on Armed Services', 'senate', null)`);
    await db.query(`insert into congress.committee_industries values ('SSAS', 'defense', 'Common defense', 'https://example.org/rules')`);
    await db.query(`insert into congress.committee_versions values ('x', '${daysAgo(300)}', true, 1300), ('y', '${daysAgo(60)}', true, 1300)`);
    await db.query(`insert into congress.committee_service values ('SSAS', 'C000003', '${daysAgo(300)}', '${daysAgo(60)}')`);
    // 25 earlier trades elsewhere, over a year and more.
    await db.query(`insert into congress.transactions (filing_id, line_no, owner, asset_name, asset_type, ticker, side, traded_on, amount_min, amount_max, is_active, first_filed_on)
      select 'senate:c1', n, 'self', 'Example Corp', 'Stock', 'EXMP', 'buy', '${first}', 1001, 15000, true, '${daysAgo(390)}' from generate_series(1, 25) n`);
  });
  const trade = async (line: number, { name = 'Armor Works Inc', type = 'Stock', ticker = 'ARMR' as string | null, on = daysAgo(50), min = 1001 }) =>
    db.query(`insert into congress.transactions (filing_id, line_no, owner, asset_name, asset_type, ticker, side, traded_on, amount_min, amount_max, is_active) values ('senate:c1', $1, 'spouse', $2, $3, $4, 'buy', $5, $6, $7, true)`, [line, name, type, ticker, on, min, min + 14000]);
  const shown = async () => (await get<Overlaps>(`/members/C000003/overlaps?${Math.random()}`)).overlaps;
  const read = () => overlaps(db, 'C000003');
  afterEach(() => db.query(`delete from congress.transactions where filing_id = 'senate:c1' and line_no > 25`));

  test('the committee link and the other facts are stated', async () => {
    await trade(100, { min: 15001 });
    const { overlaps: [item], inOverseen, total, peers } = await read();
    expect(item).toMatchObject({ industry: 'defense contractors', committees: [{ id: 'SSAS', name: 'Armed Services' }], earlierTrades: 25, facts: ['first', 'largest'] });
    expect({ inOverseen, total, peers }).toEqual({ inOverseen: 1, total: 1, peers: [{ committee: 'Armed Services', industry: 'defense contractors', served: 1, traded: 1 }] });
    expect(await shown()).toHaveLength(1);
  });
  test('a trade from before the member joined is left out', async () => {
    await trade(100, { on: daysAgo(301), min: 15001 });
    expect(await read()).toMatchObject({ inOverseen: 0, total: 0, peers: [] });
  });
  test('a reused ticker, a bond and a fund are left out', async () => {
    await trade(100, { name: 'Armadillo Resorts', min: 15001 });
    await trade(101, { type: 'Corporate Bond', min: 15001 });
    expect((await read()).total).toBe(0);
  });
  test('an ordinary trade counts, but is not listed', async () => {
    await trade(99, { on: daysAgo(55), ticker: 'SHLD', name: 'Shield' });
    await trade(100, { on: daysAgo(50) });
    const { inOverseen, overlaps: items } = await read();
    expect([inOverseen, items.map((item) => item.trade.ticker)]).toEqual([2, ['SHLD']]);
  });
  test('an earlier bond, or a company named without a ticker, means a trade is not called the first', async () => {
    await trade(99, { on: daysAgo(90), ticker: null, name: 'Shield 4.5% notes', type: 'Corporate Bond' });
    await trade(100, {});
    expect((await read()).total).toBe(0);
  });
  test('nothing is called first or largest after a report that could not be read', async () => {
    await trade(100, { min: 15001 });
    await db.query(`insert into congress.filings (id, chamber, doc_id, kind, filed_on, filer_first, filer_last, bioguide_id, format, status, source_url) values
      ('senate:c2', 'senate', 'c2', 'ptr', '${daysAgo(200)}', 'Cy', 'Instance', 'C000003', 'scanned', 'scanned', 'https://example.org/c2')`);
    expect((await read()).total).toBe(0);
    await db.query(`delete from congress.filings where id = 'senate:c2'`);
  });
  test('a late trade is listed, and the published method names the rule', async () => {
    await trade(99, { on: daysAgo(100), min: 1001 });
    await trade(100, { on: daysAgo(90), min: 1001 });
    expect((await read()).overlaps.map((item) => item.facts)).toEqual([['late'], ['first', 'late']]);
    const { industries, since } = await get<Oversight>('/oversight');
    expect(since).toBe(daysAgo(300));
    expect(industries).toEqual([{ label: 'defense contractors', companies: [{ ticker: 'ARMR', name: 'Armor Works' }, { ticker: 'SHLD', name: 'Shield' }], committees: [{ name: 'Senate Committee on Armed Services', ruleText: 'Common defense', sourceUrl: 'https://example.org/rules' }] }]);
  });
});

describe('requests', () => {
  test('filters combine, and search text is not a pattern', async () => {
    expect((await get<TradePage>('/trades?chamber=house&side=sell&owner=spouse')).total).toBe(1);
    expect((await get<TradePage>('/trades?minDays=41&maxDays=45')).trades.map((trade) => trade.daysToDisclose)).toEqual([45]);
    expect((await get<TradePage>(`/trades?q=${encodeURIComponent('100% sample_')}`)).total).toBe(1);
    expect((await get<TradePage>(`/trades?q=${encodeURIComponent('e%e')}`)).total).toBe(0);
    expect((await get<TradePage>(`/trades?q=${encodeURIComponent("'; drop table congress.trades; --")}`)).total).toBe(0);
  });
  test('pages do not overlap', async () => {
    const ids = await Promise.all([1, 2, 3].map(async (page) => (await get<TradePage>(`/trades?pageSize=1&page=${page}`)).trades[0]!.id));
    expect(new Set(ids).size).toBe(3);
  });
  test.each(['/trades?side=nope', '/trades?from=2026-02-30', '/trades?pageSize=5000', '/trades?unknown=1', '/members/xyz', '/search?q=a'])('%s is refused', (path) => get(path, 400));
  test.each(['/members/Z999999', '/stocks/NOPE', '/members/A000001/holdings/2012', '/nothing'])('%s is not found', (path) => get(path, 404));
  test('every other endpoint answers on real SQL', async () => {
    for (const path of ['/status', '/members', '/stocks', '/search?q=exa', '/members/A000001/votes', '/members/A000001/overlaps', '/members/A000001/holdings/2025']) await get(path);
  });
  test('an unchanged answer is not sent twice', async () => {
    const first = await app.request('/v1/overview');
    const second = await app.request('/v1/overview', { headers: { 'if-none-match': first.headers.get('etag')! } });
    expect(second.status).toBe(304);
  });
});

test('with the database gone: a clear 503 that no cache keeps, and /health still works', async () => {
  const broken = createApp({ query: () => Promise.reject(new Error('planLimitReached')), one: () => Promise.reject(new Error('planLimitReached')) });
  const response = await broken.request('/v1/overview');
  expect(response.status).toBe(503);
  expect(response.headers.get('cache-control')).toBe('no-store');
  expect(await response.text()).not.toContain('planLimitReached');
  expect((await broken.request('/health')).status).toBe(200);
});
