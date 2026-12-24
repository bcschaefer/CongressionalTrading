# Load the data yourself, step by step

By the end you will have about 74,000 trades and 420,000 reported holdings in your own PostgreSQL database.

## 1. Install

You need [Node.js 22.13 or newer](https://nodejs.org). Check with `node --version`. Then, in the project folder:

```bash
corepack enable
```
```bash
pnpm install
```
```bash
cp .env.example .env
```

## 2. Decide about the Senate's terms

The Senate site asks every visitor to agree not to use the reports for commercial purposes, credit ratings, soliciting money or anything unlawful. [Read the terms](https://efdsearch.senate.gov/search/home/). If you agree, set this in `.env`:

```
SENATE_EFD_TERMS_ACCEPTED=yes
```

The pipeline accepts the form on your behalf only if you set this. Otherwise the Senate stage fails with an explanation and the other stages still run.

## 3. Choose a database

**On your computer.** This runs a real PostgreSQL 17 from an npm package. Leave it open:

```bash
pnpm db:local
```

If you prefer Docker, `docker compose up -d` starts one at the same address.

**Somewhere else.** Put its address in `.env` as `DATABASE_URL`. Any PostgreSQL 15 or newer works, and 500 MB of space is enough. Everything goes into a schema named `congress`, so an existing database is not disturbed. [deploy.md](deploy.md) has notes on hosts.

## 4. Load everything

```bash
pnpm data backfill
```

This creates the tables, then takes about 45 minutes. The Senate time is an estimate, because its pace was slowed after the last full load:

| Stage | What it does | Time |
|---|---|---|
| `members` | Members, terms, committees | seconds |
| `house_list`, `house_read` | Lists House filings and reads about 12,500 PDFs | 8 min |
| `senate_list`, `senate_read` | Lists Senate filings and reads about 3,500 pages, two a second at most | 30 min |
| `amendments` | Retires trades and reports that were later corrected | seconds |
| `industries` | The curated lists in `pipeline/data` | seconds |
| `committees` | Who sat on which committee since 2012 | seconds |
| `prices` | Daily prices for about 2,900 tickers | 3 min |
| `votes` | Roll-call votes of the last three Congresses | seconds |

You can stop it at any time. Running it again continues with what is missing.

Downloads are kept in `.data/raw` (1.3 GB). **Keep this folder.** The law has reports destroyed six years after a member leaves office, so some can never be downloaded again.

## 5. Check the result

```bash
pnpm data status
```

On December 24, 2026 a full load gave:

| | Filings | Read | Scanned images | Withdrawn |
|---|---:|---:|---:|---:|
| House trade reports | 8,522 | 6,045 | 2,477 | |
| House annual reports | 9,223 | 6,410 | 2,813 | |
| Senate trade reports | 2,443 | 1,838 | 605 | |
| Senate annual reports | 2,071 | 1,626 | 435 | 10 |

That is 74,505 trades by 386 members. Yours should be a little higher, because filings are added daily. `unread` should be 0 or close to it.

`unmatched` was 107: 102 Senate reports from before the person took office, and five House reports to check by hand. The House part of this load was repeated into a second, empty database, and both had exactly the same trades and holdings.

## 6. Use it

Two views answer most questions: `congress.trades` and `congress.net_worth`. Corrected and withdrawn rows are already left out, and `days_to_disclose` counts to the day a trade was first disclosed. All amounts are ranges, and an empty upper end means the form had no limit.

```sql
-- Who traded NVIDIA this year?
select m.full_name, m.party, t.side, t.traded_on, t.amount_min, t.amount_max, t.source_url
from congress.trades t join congress.members m using (bioguide_id)
where t.ticker = 'NVDA' and t.traded_on >= '2026-01-01'
order by t.traded_on desc;

-- Whose trades are disclosed late? One late report can hold hundreds of trades, so count the reports too.
select m.full_name, count(t.days_to_disclose) as trades, count(*) filter (where t.days_to_disclose > 45) as late,
  count(distinct t.filing_id) filter (where t.days_to_disclose > 45) as late_reports
from congress.trades t join congress.members m using (bioguide_id)
group by 1 having count(*) >= 20 order by late desc limit 20;

-- What does someone own?
select h.name, h.category, h.value_min, h.value_max
from congress.net_worth w join congress.holdings h using (filing_id)
where w.bioguide_id = 'P000197' and w.covers_year = 2025 and h.kind = 'asset'
order by h.value_min desc;
```

[data.md](data.md) describes every table.

## 7. Keep it current

```bash
pnpm data sync
```

Run it once a day. It takes under a minute and about 35 database queries. If it does not run for a month, the next run goes back far enough to catch up. [deploy.md](deploy.md) shows how to schedule it.

## If something goes wrong

The run prints each stage with its result, ends with an error code if any stage failed, and stores the same details in `congress.sync_runs`.

- **`The Senate site is refusing requests` (HTTP 403):** its security system has blocked your network, usually after too many requests. This happened while this version was being built, after three full searches and about 3,500 reports in one day at up to nine a second. The pipeline now sends two a second at most and stops at the first refusal. Wait at least a day, then run `pnpm data sync` once. Do not repeat it in a loop or try to get around the block. Everything already loaded is kept.
- **`HTTP 503` or timeouts:** the government site is down or busy. Run `sync` again later.
- **`filings failed, e.g. …`:** many documents could not be read at once, so a site probably changed its format. The parsers are in `pipeline/src/parsers`, one per kind of report. Fix one, raise `PARSER_VERSION` in `types.ts`, and run `pnpm data reparse` to read your saved copies again.
- **Prices fail:** Yahoo's endpoint is unofficial. It is used only in `pipeline/src/sources/prices.ts`, so another provider can replace it there.
- **A new member is not recognised:** `members` comes from the community-run [congress-legislators](https://github.com/unitedstates/congress-legislators) list, which can lag by a few days. A trade report is stored without a member and matched on a later run.
- **A report is listed under `unmatched_examples`:** the name almost fits a member. If it is that person, add the name they file under to `ALSO_KNOWN_AS` in `pipeline/src/stages/match.ts` and run `pnpm data reparse`. Do not loosen the rule itself (see [data.md](data.md)).
