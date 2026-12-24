import type { Database } from '@ct/database';
import { archived } from '../lib/archive.ts';
import { forEachLimit } from '../lib/http.ts';
import { parseHouseAnnual } from '../parsers/house-annual.ts';
import { parseHousePtr } from '../parsers/house-ptr.ts';
import { parseSenateAnnual } from '../parsers/senate-annual.ts';
import { parseSenatePtr } from '../parsers/senate-ptr.ts';
import { PARSER_VERSION, type Holding, type Parsed, type Transaction } from '../parsers/types.ts';
import { downloadHousePdf } from '../sources/house.ts';
import { ReportWithdrawn, SenateRefused, type SenateSession } from '../sources/senate.ts';

type Pending = { id: string; doc_id: string; kind: 'ptr' | 'annual'; filed_on: string | null; source_url: string };
type Outcome = { id: string; status: 'parsed' | 'empty' | 'failed' | 'withdrawn'; error: string | null; transactions: object[]; holdings: object[] };

const MAX_ATTEMPTS = 5;
const BATCH = 60;
// Gentle on purpose: these are small public servers.
const CONCURRENCY = { house: 6, senate: 3 };

const transactionRow = (id: string) => (row: Transaction, index: number) => ({
  filing_id: id, line_no: index + 1, owner: row.owner, asset_name: row.assetName, asset_type: row.assetType, ticker: row.ticker,
  ticker_reported: row.tickerReported, side: row.side, is_partial: row.isPartial, traded_on: row.tradedOn, date_corrected: row.dateCorrected,
  notified_on: row.notifiedOn, amount_min: row.amountMin, amount_max: row.amountMax, comment: row.comment, row_status: row.rowStatus,
  is_active: row.rowStatus !== 'deleted',
});

const holdingRow = (id: string) => (row: Holding, index: number) => ({
  filing_id: id, line_no: index + 1, kind: row.kind, name: row.name, asset_type: row.assetType, category: row.category, owner: row.owner,
  ticker: row.ticker, value_min: row.valueMin, value_max: row.valueMax,
});

async function read(filing: Pending, chamber: 'house' | 'senate', session: SenateSession | null): Promise<Outcome> {
  const outcome: Outcome = { id: filing.id, status: 'parsed', error: null, transactions: [], holdings: [] };
  try {
    let parsed: Parsed<Transaction> | Parsed<Holding>;
    if (chamber === 'house') {
      const folder = filing.source_url.split('/').at(-2)!;
      const pdf = await archived(`house/${filing.kind}/${folder}/${filing.doc_id}.pdf`, () => downloadHousePdf(filing.source_url));
      parsed = filing.kind === 'ptr' ? await parseHousePtr(pdf, filing.filed_on) : await parseHouseAnnual(pdf);
    } else {
      const page = await archived(`senate/${filing.kind}/${filing.doc_id}.html`, async () => {
        if (!session) throw new Error('No Senate session');
        return new TextEncoder().encode(await session.getReport(filing.source_url));
      });
      const html = new TextDecoder().decode(page);
      parsed = filing.kind === 'ptr' ? parseSenatePtr(html, filing.filed_on) : parseSenateAnnual(html);
    }
    if (filing.kind === 'ptr') outcome.transactions = (parsed as Parsed<Transaction>).rows.map(transactionRow(filing.id));
    else outcome.holdings = (parsed as Parsed<Holding>).rows.map(holdingRow(filing.id));
    if (!parsed.rows.length) outcome.status = 'empty';
    if (parsed.problems.length) outcome.error = `${parsed.problems.length} unreadable: ${parsed.problems.slice(0, 5).join(' ;; ')}`.slice(0, 1000);
  } catch (error) {
    if (error instanceof SenateRefused) throw error; // says nothing about this filing
    outcome.status = error instanceof ReportWithdrawn ? 'withdrawn' : 'failed';
    outcome.error = (error as Error).message.slice(0, 1000);
  }
  return outcome;
}

/** Writes a batch of filings in four statements, atomically. */
async function save(db: Database, batch: Outcome[]) {
  if (!batch.length) return;
  const readable = batch.filter((item) => item.status === 'parsed' || item.status === 'empty').map((item) => item.id);
  const transactions = batch.flatMap((item) => item.transactions);
  const holdings = batch.flatMap((item) => item.holdings);
  await db.transaction(async (query) => {
    await query(
      `with gone as (delete from congress.transactions where filing_id = any($1)) delete from congress.holdings where filing_id = any($1)`,
      [readable]
    );
    if (transactions.length) await query('insert into congress.transactions select * from jsonb_populate_recordset(null::congress.transactions, $1)', [JSON.stringify(transactions)]);
    if (holdings.length) await query('insert into congress.holdings select * from jsonb_populate_recordset(null::congress.holdings, $1)', [JSON.stringify(holdings)]);
    await query(
      `update congress.filings f set status = r.status, error = r.error, attempts = f.attempts + 1,
         parser_version = $2, parsed_at = now()
       from jsonb_to_recordset($1) as r(id text, status text, error text) where f.id = r.id`,
      [JSON.stringify(batch.map(({ id, status, error }) => ({ id, status, error }))), PARSER_VERSION]
    );
  });
}

export async function parsePending(db: Database, chamber: 'house' | 'senate', session: SenateSession | null, log: (text: string) => void) {
  const pending = await db.query<Pending>(
    `select id, doc_id, kind, filed_on, source_url from congress.filings
     where chamber = $1 and format = 'electronic' and (status = 'pending' or (status = 'failed' and (attempts < $2 or filed_on > current_date - 60)))
     order by filed_on desc nulls last`,
    [chamber, MAX_ATTEMPTS]
  );
  const stats = { read: 0, transactions: 0, holdings: 0, empty: 0, withdrawn: 0, failed: 0, with_problems: 0, failures: [] as string[] };
  let batch: Outcome[] = [];
  let saving = Promise.resolve();
  const flush = () => {
    const ready = batch;
    batch = [];
    saving = saving.then(() => save(db, ready));
    return saving;
  };
  let refused: SenateRefused | null = null;
  await forEachLimit(pending, CONCURRENCY[chamber], async (filing) => {
    if (refused) return; // the rest stay pending for the next run
    const outcome = await read(filing, chamber, session).catch((error: Error) => {
      if (!(error instanceof SenateRefused)) throw error;
      refused = error;
      return null;
    });
    if (!outcome) return;
    stats.read += 1;
    stats.transactions += outcome.transactions.length;
    stats.holdings += outcome.holdings.length;
    if (outcome.status === 'empty') stats.empty += 1;
    if (outcome.status === 'withdrawn') stats.withdrawn += 1;
    else if (outcome.status === 'failed') {
      stats.failed += 1;
      if (stats.failures.length < 10) stats.failures.push(`${filing.id}: ${outcome.error}`);
    } else if (outcome.error) stats.with_problems += 1;
    batch.push(outcome);
    if (stats.read % 250 === 0) log(`${chamber}: ${stats.read}/${pending.length} filings read`);
    if (batch.length >= BATCH) await flush();
  });
  await flush();
  if (refused) throw refused;
  // One odd document is normal. Many at once means the site or its format changed.
  if (stats.failed >= 5 && stats.failed > stats.read * 0.2) throw new Error(`${stats.failed} of ${stats.read} ${chamber} filings failed, e.g. ${stats.failures[0]}`);
  return stats;
}
