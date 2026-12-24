import type { Database } from '@ct/database';
import { Hono, type Context } from 'hono';
import { cors } from 'hono/cors';
import { z } from 'zod';
import { ResponseCache } from './cache.ts';
import type { ApiError } from './contract.ts';
import * as queries from './queries.ts';

const ENDPOINTS = {
  '/health': 'Is the API process running? Does not use the database.',
  '/v1/status': 'When data was last updated, and how many filings could be read.',
  '/v1/overview': 'Totals, monthly activity and leaders for a front page.',
  '/v1/trades': 'Trades. Filters: from, to, chamber, party, side, owner, ticker, member, report, minAmount, late, minDays, maxDays, q. Also sort, order, page, pageSize.',
  '/v1/members': 'Every sitting member, and former members who traded.',
  '/v1/members/:id': 'One member (Bioguide ID): trades, net worth by year, committees.',
  '/v1/members/:id/holdings/:year': 'Assets and liabilities from one annual report.',
  '/v1/members/:id/votes': 'The latest 200 roll-call votes.',
  '/v1/members/:id/overlaps': 'Trades overlapping with committee work: what the member’s committees oversaw on the day of the trade.',
  '/v1/oversight': 'Which industries each committee oversees, by its chamber’s rules, and the companies counted in each.',
  '/v1/stocks': 'Every ticker traded.',
  '/v1/stocks/:ticker': 'One ticker: trades, members and price history.',
  '/v1/search?q=': 'Members and tickers by name.',
};

const date = z.iso.date();
const flag = z.enum(['true', 'false']).transform((value) => value === 'true');
const tradeQuery = z.strictObject({
  from: date.optional(),
  to: date.optional(),
  chamber: z.enum(['house', 'senate']).optional(),
  party: z.enum(['D', 'R', 'I']).optional(),
  side: z.enum(['buy', 'sell', 'exchange']).optional(),
  owner: z.enum(['self', 'spouse', 'joint', 'dependent']).optional(),
  ticker: z.string().trim().toUpperCase().max(12).optional(),
  member: z.string().regex(/^[A-Z]\d{6}$/).optional(),
  report: z.string().max(80).regex(/^(house|senate):[\w-]+$/).optional(),
  minAmount: z.coerce.number().int().min(0).optional(),
  minDays: z.coerce.number().int().min(0).optional(),
  maxDays: z.coerce.number().int().min(0).optional(),
  late: flag.optional(),
  q: z.string().trim().min(2).max(80).optional(),
  sort: z.enum(['traded', 'filed', 'amount', 'delay']).default('traded'),
  order: z.enum(['asc', 'desc']).default('desc'),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(50),
});

class BadRequest extends Error {}

function check<T>(schema: z.ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value);
  if (result.success) return result.data;
  throw new BadRequest(result.error.issues.map((issue) => `${issue.path.join('.') || 'query'}: ${issue.message}`).join('; '));
}

const failure = (code: ApiError['error']['code'], message: string): ApiError => ({ error: { code, message } });

export function createApp(db: Pick<Database, 'query' | 'one'>, options: { corsOrigins?: string[]; cache?: ResponseCache } = {}) {
  const cache = options.cache ?? new ResponseCache(() => queries.readVersion(db), { maxEntries: 1000, recheckMs: Number(process.env.API_RECHECK_SECONDS ?? 600) * 1000 });
  const app = new Hono();
  app.use('*', cors({ origin: options.corsOrigins ?? [], allowMethods: ['GET', 'HEAD', 'OPTIONS'] }));

  /** Answers from the cache, and tells browsers and CDNs how to cache too. */
  const send = async (c: Context, key: string, produce: () => Promise<unknown>) => {
    const entry = await cache.get(key, async () => {
      const value = await produce();
      return value === null ? { value: failure('not_found', 'Nothing here by that name.'), status: 404 } : { value, status: 200 };
    });
    c.header('etag', entry.etag);
    c.header('x-cache', entry.state);
    c.header('cache-control', 'public, max-age=300, s-maxage=3600, stale-while-revalidate=86400, stale-if-error=604800');
    if (c.req.header('if-none-match') === entry.etag) return c.body(null, 304);
    return c.body(entry.body, entry.status, { 'content-type': 'application/json; charset=utf-8' });
  };

  app.get('/', (c) => c.json({ name: 'Congressional Trading API', endpoints: ENDPOINTS }));
  app.get('/health', (c) => c.json({ ok: true }));
  app.get('/v1/status', (c) => send(c, 'status', () => queries.status(db)));
  app.get('/v1/overview', (c) => send(c, 'overview', () => queries.overview(db)));
  app.get('/v1/trades', (c) => {
    const filters = check(tradeQuery, c.req.query());
    return send(c, `trades:${JSON.stringify(Object.entries(filters).sort())}`, () => queries.trades(db, filters));
  });
  app.get('/v1/members', (c) => send(c, 'members', () => queries.members(db)));
  const memberId = (c: Context) => check(z.string().toUpperCase().regex(/^[A-Z]\d{6}$/, 'expected a Bioguide ID such as P000197'), c.req.param('id'));
  app.get('/v1/members/:id', (c) => {
    const id = memberId(c);
    return send(c, `member:${id}`, () => queries.member(db, id));
  });
  app.get('/v1/members/:id/holdings/:year', (c) => {
    const [id, year] = [memberId(c), check(z.coerce.number().int().min(2008).max(2100), c.req.param('year'))];
    return send(c, `holdings:${id}:${year}`, () => queries.holdings(db, id, year));
  });
  app.get('/v1/members/:id/votes', (c) => {
    const id = memberId(c);
    return send(c, `votes:${id}`, () => queries.votes(db, id));
  });
  app.get('/v1/members/:id/overlaps', (c) => {
    const id = memberId(c);
    return send(c, `overlaps:${id}`, () => queries.overlaps(db, id));
  });
  app.get('/v1/oversight', (c) => send(c, 'oversight', () => queries.oversight(db)));
  app.get('/v1/stocks', (c) => send(c, 'stocks', () => queries.stocks(db)));
  app.get('/v1/stocks/:ticker', (c) => {
    const ticker = check(z.string().toUpperCase().regex(/^[A-Z][A-Z0-9.]{0,11}$/, 'expected a ticker such as NVDA'), c.req.param('ticker'));
    return send(c, `stock:${ticker}`, () => queries.stock(db, ticker));
  });
  app.get('/v1/search', (c) => {
    const q = check(z.string().trim().min(2, 'type at least 2 characters').max(80), c.req.query('q') ?? '');
    return send(c, `search:${q.toLowerCase()}`, () => queries.search(db, q));
  });

  app.notFound((c) => c.json(failure('not_found', 'No such endpoint. See / for the list.'), 404));
  app.onError((error, c) => {
    if (error instanceof BadRequest) return c.json(failure('bad_request', error.message), 400);
    console.error(`${c.req.method} ${c.req.path} failed:`, error.message);
    c.header('cache-control', 'no-store');
    c.header('retry-after', '60');
    return c.json(failure('unavailable', 'The database cannot be reached right now.'), 503);
  });
  return app;
}
