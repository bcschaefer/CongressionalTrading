import { afterAll, beforeAll, expect, test } from 'vitest';
import { Database, migrate } from '../src/index.ts';
import { startTestDatabase } from '../src/testing.ts';

let server: Awaited<ReturnType<typeof startTestDatabase>>;
let db: Database;
beforeAll(async () => {
  server = await startTestDatabase();
  db = new Database(server.url);
}, 60_000);
afterAll(async () => {
  await db.close();
  await server.stop();
});

test('migrating twice changes nothing', async () => {
  expect(await migrate(server.url)).toEqual([]);
});

test('dates stay calendar dates and money stays exact', async () => {
  expect(await db.one(`select date '2026-01-31' as day, 50000001::bigint as amount, array[date '2026-01-31'] as days`)).toEqual({ day: '2026-01-31', amount: 50000001, days: ['2026-01-31'] });
});

test('the database refuses impossible amounts', async () => {
  await db.query(`insert into congress.filings (id, chamber, doc_id, kind, filer_first, filer_last, format, source_url) values ('house:1', 'house', '1', 'ptr', 'Pat', 'Example', 'electronic', 'https://example.org')`);
  const insert = (min: number, max: number) =>
    db.query(`insert into congress.transactions (filing_id, line_no, owner, asset_name, side, traded_on, amount_min, amount_max) values ('house:1', 1, 'self', 'Example', 'buy', '2026-01-02', $1, $2)`, [min, max]);
  // v1 stored 1,130 "amounts" of zero or less.
  await expect(insert(-900, 15000)).rejects.toThrow();
  await expect(insert(15000, 1001)).rejects.toThrow();
});
