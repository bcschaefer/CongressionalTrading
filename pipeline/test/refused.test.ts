import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Database } from '@ct/database';
import { startTestDatabase } from '@ct/database/testing';
import { afterAll, beforeAll, expect, test, vi } from 'vitest';
import { SenateSession } from '../src/sources/senate.ts';
import { parsePending } from '../src/stages/parse.ts';

let server: Awaited<ReturnType<typeof startTestDatabase>>;
let db: Database;
let folder: string;

beforeAll(async () => {
  server = await startTestDatabase();
  db = new Database(server.url);
  folder = await mkdtemp(path.join(tmpdir(), 'ct-'));
  vi.stubEnv('RAW_ARCHIVE_DIR', folder);
  vi.stubEnv('SENATE_EFD_TERMS_ACCEPTED', 'yes');
}, 60_000);
afterAll(async () => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  await db.close();
  await server.stop();
  await rm(folder, { recursive: true });
});

test('when the Senate refuses, the pipeline stops at once and keeps its place', async () => {
  for (const id of ['1', '2', '3', '4', '5']) {
    await db.query(
      `insert into congress.filings (id, chamber, doc_id, kind, filed_on, filer_first, filer_last, format, status, source_url)
       values ($1, 'senate', $2, 'ptr', '2026-12-01', 'Bo', 'Sample', 'electronic', 'pending', 'https://efdsearch.senate.gov/search/view/ptr/' || $2 || '/')`,
      [`senate:${id}`, id]
    );
  }
  const fetched = vi.fn(async () => new Response('Unauthorized', { status: 403 }));
  vi.stubGlobal('fetch', fetched);

  await expect(parsePending(db, 'senate', new SenateSession(), () => {})).rejects.toThrow(/refusing requests/);

  expect(fetched).toHaveBeenCalledTimes(1);
  expect(await db.query('select distinct status, attempts from congress.filings')).toEqual([{ status: 'pending', attempts: 0 }]);
});
