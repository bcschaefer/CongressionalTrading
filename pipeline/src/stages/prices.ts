import type { Database } from '@ct/database';
import { forEachLimit } from '../lib/http.ts';
import { addDays } from '../lib/values.ts';
import { loadPrices } from '../sources/prices.ts';

/** Refreshes the prices that need it most: never loaded, then recently traded. */
export async function syncPrices(db: Database, limit: number, log: (text: string) => void) {
  const due = await db.query<{ ticker: string; first: string }>(
    `with traded as (select ticker, min(traded_on) as first, max(traded_on) as last from congress.trades where ticker is not null group by ticker
       union all select 'SPY', date '2012-01-01', current_date)
     select t.ticker, min(t.first) as first from traded t left join congress.prices p using (ticker)
     where p.ticker is null
        or (p.status = 'ok' and p.refreshed_at < now() - case when t.last > current_date - 365 then interval '20 hours' else interval '14 days' end)
        or (p.status = 'not_found' and p.refreshed_at < now() - interval '60 days')
     group by t.ticker, p.refreshed_at order by (p.refreshed_at is null) desc, p.refreshed_at, max(t.last) desc limit $1`,
    [limit]
  );
  const stats = { due: due.length, updated: 0, not_found: 0, failed: 0 };
  let batch: object[] = [];
  let saving = Promise.resolve();
  const flush = () => {
    const rows = batch;
    batch = [];
    saving = saving.then(async () => {
      if (!rows.length) return;
      await db.query(
        `insert into congress.prices (ticker, dates, closes, name, status)
         select ticker, coalesce(dates, '{}'), coalesce(closes, '{}'), name, status from jsonb_populate_recordset(null::congress.prices, $1)
         on conflict (ticker) do update set status = case when congress.prices.status = 'ok' then 'ok' else excluded.status end,
           dates = case when excluded.status = 'ok' then excluded.dates else congress.prices.dates end,
           closes = case when excluded.status = 'ok' then excluded.closes else congress.prices.closes end,
           name = coalesce(excluded.name, congress.prices.name), refreshed_at = now()`,
        [JSON.stringify(rows)]
      );
    });
    return saving;
  };
  let done = 0;
  await forEachLimit(due, 4, async ({ ticker, first }) => {
    try {
      const series = await loadPrices(ticker, addDays(first, -120));
      batch.push(series ? { ticker, ...series, status: 'ok' } : { ticker, status: 'not_found' });
      stats[series ? 'updated' : 'not_found'] += 1;
    } catch {
      stats.failed += 1;
    }
    done += 1;
    if (done % 500 === 0) log(`prices: ${done}/${due.length}`);
    if (batch.length >= 40) await flush();
  });
  await flush();
  if (due.length > 20 && stats.failed > due.length / 2) throw new Error(`Price provider failed for ${stats.failed} of ${due.length} tickers`);
  return stats;
}
