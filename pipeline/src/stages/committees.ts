import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { REPO_ROOT, type Database } from '@ct/database';
import { parse } from 'csv-parse/sync';
import { addDays } from '../lib/values.ts';
import { listVersions, loadVersion, type Seats } from '../sources/committee-history.ts';

/**
 * A complete list names about 1,250 to 1,370 seats. Shorter ones appear while the
 * lists are rebuilt, mostly in the first weeks of a Congress, and are skipped.
 */
const COMPLETE = 1200;

export type Service = { committee_id: string; bioguide_id: string; first_seen: string; last_seen: string };

/**
 * Adds one version of the list. Someone counts as serving only between two
 * lists that both name them, so a change that happened between two lists is
 * never dated too generously. Returns the rows that were added or changed.
 */
export function extendService(rows: Service[], seats: Seats, listedOn: string, previous: string | null): Service[] {
  const waiting = new Set(seats);
  const changed: Service[] = [];
  for (const row of rows) {
    if (row.last_seen !== previous) continue;
    if (waiting.delete(`${row.committee_id}/${row.bioguide_id}`)) {
      row.last_seen = listedOn;
      changed.push(row);
    } else {
      // Old lists stay up for weeks after a Congress ends. Its committees do not.
      const newCongress = `${listedOn.slice(0, 4)}-01-03`;
      const ended = Number(listedOn.slice(0, 4)) % 2 === 1 && previous >= newCongress && row.first_seen <= newCongress && previous < `${listedOn.slice(0, 4)}-05-01`;
      if (ended) {
        row.last_seen = newCongress;
        changed.push(row);
      }
    }
  }
  for (const seat of waiting) {
    const [committee_id, bioguide_id] = seat.split('/') as [string, string];
    const row = { committee_id, bioguide_id, first_seen: listedOn, last_seen: listedOn };
    rows.push(row);
    changed.push(row);
  }
  return changed;
}

export async function syncCommitteeHistory(db: Database, today: string) {
  const known = (await db.one<{ any: string | null; usable: string | null }>(
    'select max(listed_on) as any, max(listed_on) filter (where usable) as usable from congress.committee_versions'))!;
  const versions = await listVersions(known.any, today); // today's list may still be edited
  const rows = await db.query<Service>('select * from congress.committee_service');
  const members = new Set((await db.query<{ id: string }>('select bioguide_id as id from congress.members')).map((row) => row.id));
  const stats = { versions: versions.length, skipped: 0 };
  let { usable: previous } = known;

  // Download a few at a time, but apply them strictly in order.
  for (let start = 0; start < versions.length; start += 8) {
    const group = versions.slice(start, start + 8);
    const lists = await Promise.all(group.map((version) => loadVersion(version.sha)));
    const changed = new Set<Service>();
    const read = group.map(({ sha, listedOn }, index) => {
      const seats = lists[index]!;
      const usable = seats.size >= COMPLETE;
      if (usable) {
        const ours = new Set([...seats].filter((seat) => members.has(seat.slice(5))));
        for (const row of extendService(rows, ours, listedOn, previous)) changed.add(row);
        previous = listedOn;
      } else stats.skipped += 1;
      return { commit_sha: sha, listed_on: listedOn, usable, seats: seats.size };
    });
    await db.transaction(async (query) => {
      await query(
        `insert into congress.committee_service select * from jsonb_populate_recordset(null::congress.committee_service, $1)
         on conflict (committee_id, bioguide_id, first_seen) do update set last_seen = excluded.last_seen`,
        [JSON.stringify([...changed])]
      );
      await query('insert into congress.committee_versions select * from jsonb_populate_recordset(null::congress.committee_versions, $1)', [JSON.stringify(read)]);
    });
  }
  // A change in the source's format must not look like "nothing new" for ever.
  const newest = versions.at(-1)?.listedOn ?? known.any;
  if (!previous || addDays(previous, 150) < newest!) throw new Error(`No complete committee list since ${previous ?? 'the start'}. Has its format changed?`);
  return { ...stats, newest: previous };
}

const FILES = { industries: ['industry', 'label'], companies: ['ticker', 'company', 'industry', 'name_match', 'since'], committee_industries: ['committee_id', 'industry', 'rule_text', 'source_url'] } as const;

/** Loads the curated lists. The files are the source: the tables are replaced each time. */
export async function syncIndustries(db: Database) {
  const load = async (file: string) =>
    parse(await readFile(path.join(REPO_ROOT, 'pipeline/data', file), 'utf8'), { columns: true, skip_empty_lines: true, cast: (value) => value || null }) as Record<string, string>[];
  const data = { industries: await load('industries.csv'), companies: await load('companies.csv'), committee_industries: await load('committees.csv') };
  await db.transaction(async (query) => {
    await query('truncate congress.committee_industries, congress.companies, congress.industries');
    for (const [table, columns] of Object.entries(FILES)) {
      await query(`insert into congress.${table} (${columns.join(', ')}) select ${columns.join(', ')} from jsonb_populate_recordset(null::congress.${table}, $1)`, [JSON.stringify(data[table as keyof typeof data])]);
    }
  });
  return { companies: data.companies.length, committee_links: data.committee_industries.length };
}
