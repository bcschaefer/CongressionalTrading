import { Database } from '@ct/database';
import { startTestDatabase } from '@ct/database/testing';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { fillAssetTypes } from '../src/stages/asset-types.ts';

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

test('missing kinds come from later reports, and only where they agree', async () => {
  await db.query(`insert into congress.members (bioguide_id, first_name, last_name, full_name, party, chamber, state, district, in_office, first_took_office) values
    ('A000001', 'Ada', 'Example', 'Ada Example', 'D', 'house', 'CA', 1, true, '2015-01-03'), ('B000002', 'Bo', 'Sample', 'Bo Sample', 'R', 'house', 'TX', 2, true, '2015-01-03')`);
  const filing = (id: string, member: string, year: number) => `('house:${id}', 'house', '${id}', 'annual', '${year + 1}-05-15', 'Ada', 'Example', '${member}', 'electronic', 'parsed', 'https://example.org/${id}', ${year})`;
  await db.query(`insert into congress.filings (id, chamber, doc_id, kind, filed_on, filer_first, filer_last, bioguide_id, format, status, source_url, covers_year)
    values ${[filing('old', 'A000001', 2014), filing('new', 'A000001', 2020), filing('other', 'B000002', 2020)].join(', ')}`);
  const rows: [string, string, string | null, string][] = [
    ['old', 'IRA > Harbor Growth', null, 'Other'], ['old', 'Elm Street 12', null, 'Other'], ['old', 'Mixed Holdings', null, 'Other'], ['old', 'Example Corp', null, 'Stocks'], ['old', 'Unknown thing', null, 'Other'],
    ['new', 'Roth > HARBOR GROWTH', 'MF', 'Funds'], ['new', 'Example Corp', 'OP', 'Options'],
    ['other', 'Elm Street 12', 'RP', 'Real estate'], ['other', 'Mixed Holdings', 'ST', 'Stocks'], ['other', 'Mixed Holdings', 'OL', 'Business'],
  ];
  await db.query(`insert into congress.holdings (filing_id, line_no, kind, name, asset_type, category, owner, value_min, value_max)
    values ${rows.map(([id, name, type, category], index) => `('house:${id}', ${index + 1}, 'asset', '${name}', ${type ? `'${type}'` : 'null'}, '${category}', 'self', 1001, 15000)`).join(', ')}`);
  expect(await fillAssetTypes(db)).toEqual({ changed: 2, unknown: 2 });
  const filled = await db.query<{ name: string; category: string; asset_type: null }>(`select name, category, asset_type from congress.holdings where filing_id = 'house:old' order by line_no`);
  expect(filled.map((row) => row.category)).toEqual(['Funds', 'Real estate', 'Other', 'Stocks', 'Other']);
  expect(filled.every((row) => row.asset_type === null)).toBe(true);
  expect(await fillAssetTypes(db)).toEqual({ changed: 0, unknown: 2 });
});
