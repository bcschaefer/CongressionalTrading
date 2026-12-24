import { Database, databaseUrl, loadEnv, migrate } from '@ct/database';
import { PARSER_VERSION } from './parsers/types.ts';
import { SenateSession } from './sources/senate.ts';
import { congressOn } from './sources/votes.ts';
import { resolveAmendments } from './stages/amendments.ts';
import { fillAssetTypes } from './stages/asset-types.ts';
import { syncCommitteeHistory, syncIndustries } from './stages/committees.ts';
import { discoverHouse, discoverSenate, rematch } from './stages/discover.ts';
import { syncMembers } from './stages/members.ts';
import type { Seat } from './stages/match.ts';
import { parsePending } from './stages/parse.ts';
import { syncPrices } from './stages/prices.ts';
import { syncVotes } from './stages/votes.ts';

const HELP = `Usage: pnpm data <command>

  backfill   Load everything since 2012. Safe to stop and re-run: it resumes.
  sync       Load what is new since the last run. Run this daily.
  reparse    Re-read filings after a parser change, using the local archive,
             and match all filings to members again.
  status     Show what is in the database and how the last runs went.

Options
  --only=house,senate,prices,votes,committees   Limit a backfill or sync to some sources.`;

type Stage = { ok: boolean; seconds: number; [key: string]: unknown };

async function run(command: 'backfill' | 'sync', only: Set<string> | null) {
  const url = databaseUrl();
  await migrate(url);
  const db = new Database(url);
  const all = command === 'backfill';
  const now = new Date();
  const today = now.toISOString().slice(0, 10);
  const wants = (name: string) => !only || only.has(name);
  const { id } = (await db.one<{ id: number }>('insert into congress.sync_runs (command) values ($1) returning id', [command]))!;
  const stages: Record<string, Stage> = {};
  const log = (text: string) => console.log(`  ${text}`);

  // Each stage stands alone: a Senate outage must not stop House data, and it
  // must not be hidden either. Any failure makes the run exit non-zero.
  const stage = async <T extends object>(name: string, work: () => Promise<T>): Promise<T | null> => {
    const started = Date.now();
    const queries = db.queries;
    console.log(`> ${name}`);
    try {
      const result = await work();
      const { seats: _seats, ...stats } = result as T & { seats?: unknown };
      stages[name] = { ok: true, seconds: Math.round((Date.now() - started) / 1000), queries: db.queries - queries, ...stats };
      log(JSON.stringify(stages[name]));
      return result;
    } catch (error) {
      stages[name] = { ok: false, seconds: Math.round((Date.now() - started) / 1000), error: (error as Error).message };
      console.error(`  FAILED: ${(error as Error).message}`);
      return null;
    }
  };

  const congress = await stage('members', () => syncMembers(db));
  const seats: Seat[] = congress?.seats ?? [];
  if (seats.length && wants('house')) {
    if (await stage('house_list', () => discoverHouse(db, seats, { all, today }))) await stage('house_read', () => parsePending(db, 'house', null, log));
  }
  if (seats.length && wants('senate')) {
    let session: SenateSession | null = null;
    const listed = await stage('senate_list', () => {
      session = new SenateSession();
      return discoverSenate(db, seats, session, { all });
    });
    if (listed) await stage('senate_read', () => parsePending(db, 'senate', session, log));
  }
  await stage('amendments', () => resolveAmendments(db));
  await stage('asset_types', () => fillAssetTypes(db));
  await stage('industries', () => syncIndustries(db));
  if (congress && wants('committees')) await stage('committees', () => syncCommitteeHistory(db, today));
  if (wants('prices')) await stage('prices', () => syncPrices(db, all ? 10_000 : 400, log));
  if (wants('votes')) {
    const current = congressOn(now);
    await stage('votes', () => syncVotes(db, all ? [current - 2, current - 1, current] : [current]));
  }

  const results = Object.values(stages);
  const failed = results.filter((item) => !item.ok).length;
  const status = failed === 0 ? 'ok' : failed === results.length ? 'failed' : 'partial';
  await db.query('update congress.sync_runs set finished_at = now(), status = $2, stages = $3, db_queries = $4 where id = $1', [id, status, JSON.stringify(stages), db.queries + 1]);
  await db.close();
  console.log(`Finished: ${status}, ${db.queries} database queries.`);
  if (status !== 'ok') process.exitCode = 1;
}

async function reparse() {
  const db = new Database();
  console.log('matching:', await rematch(db, (await syncMembers(db)).seats));
  const [row] = await db.query<{ count: number }>(
    `with reset as (update congress.filings set status = 'pending', attempts = 0
       where format = 'electronic' and (parser_version is distinct from $1 or status = 'failed') returning 1) select count(*) from reset`,
    [PARSER_VERSION]
  );
  console.log(`${row!.count} filings to re-read with parser version ${PARSER_VERSION}`);
  const log = (text: string) => console.log(`  ${text}`);
  console.log(await parsePending(db, 'house', null, log));
  const senate = process.env.SENATE_EFD_TERMS_ACCEPTED === 'yes' ? new SenateSession() : null;
  console.log(await parsePending(db, 'senate', senate, log));
  console.log(await resolveAmendments(db));
  console.log(await fillAssetTypes(db));
  // The API answers from memory until it sees a newer finished run.
  await db.query(`insert into congress.sync_runs (command, finished_at, status, db_queries) values ('reparse', now(), 'ok', $1)`, [db.queries]);
  await db.close();
}

async function status() {
  const db = new Database();
  console.table(await db.query(
    `select chamber, kind, count(*) as filings, count(*) filter (where status = 'parsed') as parsed, count(*) filter (where status = 'scanned') as scanned,
       count(*) filter (where status = 'empty') as empty, count(*) filter (where status in ('failed', 'pending')) as unread,
       count(*) filter (where bioguide_id is null) as unmatched, max(filed_on) as newest from congress.filings group by 1, 2 order by 1, 2`
  ));
  console.table(await db.query(`select id, command, to_char(started_at, 'YYYY-MM-DD HH24:MI') as started, status, db_queries from congress.sync_runs order by id desc limit 5`));
  await db.close();
}

loadEnv();
const [command, ...rest] = process.argv.slice(2);
const only = rest.find((arg) => arg.startsWith('--only='));
if (command === 'backfill' || command === 'sync') await run(command, only ? new Set(only.slice(7).split(',')) : null);
else if (command === 'reparse') await reparse();
else if (command === 'status') await status();
else console.log(HELP);
