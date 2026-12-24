import type { Database } from '@ct/database';
import { daysBetween } from '../lib/values.ts';

/**
 * Amended reports restate trades that were already disclosed. Counting both
 * versions double-counts the trade, as v1 did. The chambers work differently:
 *
 *   Senate  An amendment is a complete new copy of the report, so the earlier
 *           version is superseded as a whole.
 *   House   Individual rows are marked "Amended" or "Deleted". The replaced row
 *           sits in an older filing that is not named, so it has to be found.
 *   Annual  For each member and year, the newest reasonably complete report wins.
 *
 * Everything is recomputed from the filings each time, so the result does not
 * depend on the order in which documents arrived.
 */
export async function resolveAmendments(db: Database) {
  const senate = await supersedeSenateReports(db);
  const annual = await supersedeAnnualReports(db);
  const house = await replaceHouseRows(db);
  return { ...senate, ...annual, ...house };
}

export type Row = { asset: string; ticker: string | null; side: string; traded_on: string; amount_min: number; owner: string };
const words = (value: string) => new Set(value.toLowerCase().split(/[^a-z0-9]+/).filter((word) => word.length > 2));

/** 0 = different trade, 5 = identical. An amendment usually corrects one field. */
export function similarity(a: Row, b: Row): number {
  let sameAsset = !!a.ticker && a.ticker === b.ticker;
  if (!sameAsset) {
    const [left, right] = [words(a.asset), words(b.asset)];
    const shared = [...left].filter((word) => right.has(word)).length;
    sameAsset = shared > 0 && shared / Math.max(left.size, right.size) >= 0.6;
  }
  if (!sameAsset) return 0;
  const gap = Math.abs(daysBetween(a.traded_on, b.traded_on));
  // Buying on Monday and selling on Wednesday are two trades, not a correction.
  if (a.side !== b.side && gap > 0) return 0;
  return 1 + Number(a.side === b.side) + (gap === 0 ? 1 : gap <= 7 ? 0.5 : 0) + Number(a.amount_min === b.amount_min) + Number(a.owner === b.owner);
}

type Report = { id: string; bioguide_id: string; report_date: string; amendment_number: number; superseded_by: string | null; rows: Row[] };
type Dated = Row & { line_no: number; first_filed_on: string | null };

/**
 * For each trade in a corrected report, when it was first disclosed. A trade
 * the earlier report did not list was first disclosed by the correction itself.
 */
export function firstDisclosures(older: { filed_on: string; rows: Dated[] }, newer: { rows: Dated[] }): Map<number, string> {
  const pairs = newer.rows.flatMap((row) => older.rows.map((old) => ({ row, old, score: similarity(old, row) }))).filter(({ score }) => score >= 4);
  const [used, found] = [new Set<Dated>(), new Map<number, string>()];
  for (const { row, old } of pairs.sort((a, b) => b.score - a.score)) {
    if (used.has(old) || found.has(row.line_no)) continue;
    used.add(old);
    found.set(row.line_no, old.first_filed_on ?? older.filed_on);
  }
  return found;
}

async function saveFirstDisclosures(db: Database, changes: { filing_id: string; line_no: number; first: string | null }[]) {
  if (!changes.length) return;
  await db.query(
    `update congress.transactions t set first_filed_on = c.first from jsonb_to_recordset($1) as c(filing_id text, line_no int, first date)
     where t.filing_id = c.filing_id and t.line_no = c.line_no`,
    [JSON.stringify(changes)]
  );
}

/** Decides which earlier report each Senate amendment replaces. */
export function chooseSuperseded(reports: Report[]): Map<string, string> {
  const replacedBy = new Map<string, string>();
  for (const report of [...reports].sort((a, b) => a.amendment_number - b.amendment_number || a.id.localeCompare(b.id))) {
    if (!report.amendment_number) continue;
    const earlier = reports.filter(
      (other) => other.bioguide_id === report.bioguide_id && Math.abs(daysBetween(other.report_date, report.report_date)) <= 3 && other.amendment_number < report.amendment_number && !replacedBy.has(other.id)
    );
    // A senator can file several reports on one day, and an amendment's date is
    // sometimes a day off, so the trades themselves decide.
    const scored = earlier
      .map((other) => ({ other, score: other.rows.filter((row) => report.rows.some((mine) => similarity(row, mine) >= 4)).length }))
      .sort((a, b) => b.score - a.score || b.other.amendment_number - a.other.amendment_number || a.other.id.localeCompare(b.other.id));
    const best = scored[0];
    if (!best) continue;
    const sameDay = best.other.report_date === report.report_date;
    if (sameDay ? best.score > 0 || scored.length === 1 : best.score * 2 >= Math.max(1, best.other.rows.length)) replacedBy.set(best.other.id, report.id);
  }
  return replacedBy;
}

const ROW = `jsonb_build_object('asset', t.asset_name, 'ticker', t.ticker, 'side', t.side, 'traded_on', t.traded_on, 'amount_min', t.amount_min, 'owner', t.owner, 'line_no', t.line_no, 'first_filed_on', t.first_filed_on)`;

async function supersedeSenateReports(db: Database) {
  const reports = await db.query<Report & { filed_on: string; rows: Dated[] }>(
    `select f.id, f.bioguide_id, f.filed_on, f.report_date, f.amendment_number, f.superseded_by, coalesce(jsonb_agg(${ROW}) filter (where t.filing_id is not null), '[]') as rows
     from congress.filings f left join congress.transactions t on t.filing_id = f.id
     where f.chamber = 'senate' and f.kind = 'ptr' and f.report_date is not null
       and exists (select 1 from congress.filings a where a.chamber = 'senate' and a.kind = 'ptr' and a.amendment_number > 0
         and a.bioguide_id = f.bioguide_id and a.report_date between f.report_date - 3 and f.report_date + 3)
     group by f.id`
  );
  const replacedBy = chooseSuperseded(reports);
  const changes = reports.filter((report) => report.superseded_by !== (replacedBy.get(report.id) ?? null)).map((report) => ({ id: report.id, by: replacedBy.get(report.id) ?? null }));
  if (changes.length) await db.query('update congress.filings f set superseded_by = c.by from jsonb_to_recordset($1) as c(id text, by text) where f.id = c.id', [JSON.stringify(changes)]);

  // Oldest first, so that the original date is carried through several corrections.
  const byId = new Map(reports.map((report) => [report.id, report]));
  const dates = [];
  for (const newer of [...reports].sort((a, b) => a.amendment_number - b.amendment_number)) {
    const older = reports.find((report) => replacedBy.get(report.id) === newer.id);
    const first = older ? firstDisclosures(older, byId.get(newer.id)!) : new Map<number, string>();
    for (const row of newer.rows) {
      const value = first.get(row.line_no) ?? null;
      if (value !== row.first_filed_on) dates.push({ filing_id: newer.id, line_no: row.line_no, first: value });
      row.first_filed_on = value;
    }
  }
  await saveFirstDisclosures(db, dates);
  const amendments = reports.filter((report) => report.amendment_number > 0).length;
  return { senate_amendments: amendments, senate_reports_replaced: replacedBy.size };
}

async function supersedeAnnualReports(db: Database) {
  // Some amendments contain only the corrected items. Preferring the newest
  // report with at least half of the most complete one's assets skips those.
  const [row] = await db.query<{ count: number }>(
    `with sized as (
       select f.id, f.bioguide_id, f.covers_year, f.filed_on, f.amendment_number, count(h.*) filter (where h.kind = 'asset') as assets
       from congress.filings f left join congress.holdings h on h.filing_id = f.id
       where f.kind = 'annual' and f.status in ('parsed', 'empty') and f.bioguide_id is not null and f.covers_year is not null group by f.id),
     ranked as (
       select *, max(assets) over (partition by bioguide_id, covers_year) as most from sized),
     best as (
       select distinct on (bioguide_id, covers_year) bioguide_id, covers_year, id from ranked
       order by bioguide_id, covers_year, (assets * 2 >= most) desc, filed_on desc nulls last, amendment_number desc, id),
     changed as (
       update congress.filings f set superseded_by = nullif(b.id, f.id) from best b
       where f.kind = 'annual' and f.bioguide_id = b.bioguide_id and f.covers_year = b.covers_year and f.superseded_by is distinct from nullif(b.id, f.id) returning 1)
     select count(*) from changed`
  );
  return { annual_reports_changed: row!.count };
}

type HouseRow = Row & { filing_id: string; line_no: number; bioguide_id: string; filed_on: string; row_status: string; is_active: boolean; first_filed_on?: string | null };

const key = (row: HouseRow) => `${row.filing_id}/${row.line_no}`;

/** Finds the older rows that "Amended" and "Deleted" rows refer to, oldest correction first. */
export function chooseReplacedRows(rows: HouseRow[]): Map<string, { old: HouseRow; correction: HouseRow }> {
  const replaced = new Map<string, { old: HouseRow; correction: HouseRow }>();
  // A fixed order, so that ties are settled the same way on every run.
  const byMember = Map.groupBy([...rows].sort((a, b) => a.filed_on.localeCompare(b.filed_on) || a.filing_id.localeCompare(b.filing_id) || a.line_no - b.line_no), (row) => row.bioguide_id);
  for (const own of byMember.values()) {
    const corrections = own.filter((row) => row.row_status !== 'new');
    for (const correction of corrections) {
      const best = own
        .filter((row) => row.filing_id !== correction.filing_id && row.filed_on <= correction.filed_on && row.row_status !== 'deleted' && !replaced.has(key(row)))
        .map((row) => ({ row, score: similarity(row, correction) }))
        .filter(({ score }) => score >= 3.5)
        .sort((a, b) => b.score - a.score || b.row.filed_on.localeCompare(a.row.filed_on))[0];
      if (best) replaced.set(key(best.row), { old: best.row, correction });
    }
  }
  return replaced;
}

async function replaceHouseRows(db: Database) {
  const rows = await db.query<HouseRow>(
    `select t.filing_id, t.line_no, f.bioguide_id, f.filed_on, t.row_status, t.is_active, t.first_filed_on, t.asset_name as asset, t.ticker, t.side, t.traded_on, t.amount_min, t.owner
     from congress.transactions t join congress.filings f on f.id = t.filing_id
     where f.chamber = 'house' and f.filed_on is not null and f.bioguide_id in (
       select f2.bioguide_id from congress.transactions t2 join congress.filings f2 on f2.id = t2.filing_id where t2.row_status <> 'new')`
  );
  const replaced = chooseReplacedRows(rows);
  const changes = rows
    .map((row) => ({ filing_id: row.filing_id, line_no: row.line_no, was: row.is_active, active: row.row_status !== 'deleted' && !replaced.has(key(row)) }))
    .filter((row) => row.was !== row.active);
  if (changes.length) {
    await db.query(
      `update congress.transactions t set is_active = c.active from jsonb_to_recordset($1) as c(filing_id text, line_no int, active boolean)
       where t.filing_id = c.filing_id and t.line_no = c.line_no`,
      [JSON.stringify(changes)]
    );
  }
  const first = new Map<HouseRow, string>();
  for (const { old, correction } of replaced.values()) first.set(correction, first.get(old) ?? old.filed_on);
  await saveFirstDisclosures(db, rows.filter((row) => (first.get(row) ?? null) !== row.first_filed_on).map((row) => ({ filing_id: row.filing_id, line_no: row.line_no, first: first.get(row) ?? null })));
  return { house_corrections: rows.filter((row) => row.row_status !== 'new').length, house_rows_replaced: replaced.size };
}
