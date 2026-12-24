import type { Database } from '@ct/database';
import { addDays } from '../lib/values.ts';
import { listHouseFilings } from '../sources/house.ts';
import type { SenateSession } from '../sources/senate.ts';
import type { DiscoveredFiling } from '../sources/types.ts';
import { matchFiler, type Seat } from './match.ts';

export const FIRST_YEAR = 2012;

/**
 * Records newly published filings. The whole ledger is read with one query and
 * compared in memory, and only new or changed rows are written. v1 ran at least
 * two queries per filing per day, which is what used up the monthly allowance.
 */
async function record(db: Database, found: DiscoveredFiling[], seats: Seat[], chamber: string) {
  const ledger = new Map(
    (await db.query<{ id: string; bioguide_id: string | null; filed_on: string | null; source_url: string }>(
      'select id, bioguide_id, filed_on, source_url from congress.filings where chamber = $1', [chamber]
    )).map((row) => [row.id, row])
  );
  const changed = [];
  const unmatched: string[] = [];
  let skipped = 0;
  for (const filing of new Map(found.map((item) => [item.id, item])).values()) {
    const { match, doubt } = matchFiler(filing, seats);
    const existing = ledger.get(filing.id);
    if (!match) {
      // House annual reports also come from candidates, who are out of scope.
      if (chamber === 'house' && filing.kind === 'annual' && !doubt) {
        skipped += 1;
        if (!existing) continue;
      } else unmatched.push(`${filing.filerFirst} ${filing.filerLast} (${filing.filerSeat ?? chamber}, ${filing.filedOn})`);
    }
    if (existing && existing.bioguide_id === (match?.bioguideId ?? null) && existing.filed_on === filing.filedOn && existing.source_url === filing.sourceUrl) continue;
    changed.push({
      id: filing.id, chamber: filing.chamber, doc_id: filing.docId, kind: filing.kind, subtype: filing.subtype, title: filing.title,
      covers_year: filing.coversYear, report_date: filing.reportDate, amendment_number: filing.amendmentNumber, filed_on: filing.filedOn,
      filer_first: filing.filerFirst, filer_last: filing.filerLast, filer_seat: filing.filerSeat,
      bioguide_id: match?.bioguideId ?? null, match_method: match?.method ?? null, format: filing.format,
      status: filing.format === 'scanned' ? 'scanned' : 'pending', source_url: filing.sourceUrl,
    });
  }
  for (let start = 0; start < changed.length; start += 1000) {
    await db.query(
      `insert into congress.filings (id, chamber, doc_id, kind, subtype, title, covers_year, report_date, amendment_number, filed_on,
         filer_first, filer_last, filer_seat, bioguide_id, match_method, format, status, source_url)
       select id, chamber, doc_id, kind, subtype, title, covers_year, report_date, amendment_number, filed_on,
         filer_first, filer_last, filer_seat, bioguide_id, match_method, format, status, source_url
       from jsonb_populate_recordset(null::congress.filings, $1)
       on conflict (id) do update set filed_on = excluded.filed_on, bioguide_id = excluded.bioguide_id,
         match_method = excluded.match_method, source_url = excluded.source_url`,
      [JSON.stringify(changed.slice(start, start + 1000))]
    );
  }
  return { listed: found.length, new: changed.filter((row) => !ledger.has(row.id)).length, not_members: skipped, unmatched: unmatched.length, unmatched_examples: unmatched.slice(0, 10) };
}

/**
 * The Clerk files a document under the year it *covers*, so annual reports
 * submitted in 2026 appear in the 2025 archive. Always read both years.
 */
export async function discoverHouse(db: Database, seats: Seat[], options: { all: boolean; today: string }) {
  const thisYear = Number(options.today.slice(0, 4));
  const years = Array.from({ length: thisYear - FIRST_YEAR + 1 }, (_, index) => FIRST_YEAR + index).slice(options.all ? 0 : -3);
  const found: DiscoveredFiling[] = [];
  for (const year of years) {
    try {
      found.push(...(await listHouseFilings(year)));
    } catch (error) {
      // In the first days of January the new year's archive may not exist yet.
      if (year === thisYear && options.today.slice(5, 7) === '01') continue;
      throw error;
    }
  }
  return record(db, found, seats, 'house');
}

/**
 * Searches from 45 days before the last successful Senate sync, however long ago
 * that was. v1 always looked back 30 days, so any longer outage lost filings.
 */
export async function discoverSenate(db: Database, seats: Seat[], session: SenateSession, options: { all: boolean }) {
  const last = options.all ? null : await db.one<{ day: string | null }>(
    `select max(started_at)::date as day from congress.sync_runs where stages -> 'senate_list' ->> 'ok' = 'true'`
  );
  const from = last?.day ? addDays(last.day, -45) : `${FIRST_YEAR}-01-01`;
  return { since: from, ...(await record(db, await session.listFilings(from), seats, 'senate')) };
}

/** Matches every stored filing again, after a change to the matching rules. */
export async function rematch(db: Database, seats: Seat[]) {
  const rows = await db.query<{ id: string; chamber: string; filer_first: string; filer_last: string; filer_seat: string | null; filed_on: string | null; bioguide_id: string | null; match_method: string | null }>(
    'select id, chamber, filer_first, filer_last, filer_seat, filed_on, bioguide_id, match_method from congress.filings'
  );
  const changed = rows
    .map((row) => ({ row, match: matchFiler({ chamber: row.chamber, filerFirst: row.filer_first, filerLast: row.filer_last, filerSeat: row.filer_seat, filedOn: row.filed_on }, seats).match }))
    .filter(({ row, match }) => row.bioguide_id !== (match?.bioguideId ?? null) || row.match_method !== (match?.method ?? null))
    .map(({ row, match }) => ({ id: row.id, was: row.bioguide_id, bioguide_id: match?.bioguideId ?? null, match_method: match?.method ?? null }));
  if (changed.length) {
    await db.query(
      `update congress.filings f set bioguide_id = c.bioguide_id, match_method = c.match_method
       from jsonb_to_recordset($1) as c(id text, bioguide_id text, match_method text) where f.id = c.id`,
      [JSON.stringify(changed)]
    );
  }
  return { filings: rows.length, moved: changed.filter((item) => item.was !== item.bioguide_id).length };
}
