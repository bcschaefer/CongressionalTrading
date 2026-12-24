-- Everything lives in its own schema, so this can share a database with other
-- applications (including v1 of this project) without touching their tables.
create schema if not exists congress;

-- ---------------------------------------------------------------- people ----
create table congress.members (
  bioguide_id   text primary key,
  first_name    text not null,
  last_name     text not null,
  full_name     text not null,
  nickname      text,
  party         text,
  chamber       text not null check (chamber in ('house', 'senate')),
  state         text not null,
  district      int,
  in_office     boolean not null,
  first_took_office date not null,
  left_office   date
);

-- One row per term served. Filings are matched against the seat a person held
-- *on the filing date*, which is far more reliable than comparing names.
create table congress.member_terms (
  bioguide_id text not null references congress.members on delete cascade,
  start_date  date not null,
  end_date    date not null,
  chamber     text not null check (chamber in ('house', 'senate')),
  state       text not null,
  district    int,
  party       text,
  primary key (bioguide_id, start_date)
);

create table congress.committees (
  committee_id text primary key,
  name         text not null,
  chamber      text not null check (chamber in ('house', 'senate', 'joint')),
  url          text
);

create table congress.committee_members (
  committee_id text not null references congress.committees on delete cascade,
  bioguide_id  text not null references congress.members on delete cascade,
  title        text,
  rank         int,
  primary key (committee_id, bioguide_id)
);

-- --------------------------------------------------------------- filings ----
-- One row per document published by the House Clerk or the Senate, whether or
-- not we could read it. This is the ledger that makes syncs incremental and
-- makes gaps visible instead of silent.
create table congress.filings (
  id               text primary key,              -- 'house:20033493', 'senate:<uuid>'
  chamber          text not null check (chamber in ('house', 'senate')),
  doc_id           text not null,
  kind             text not null check (kind in ('ptr', 'annual')),
  subtype          text not null default 'original'
                   check (subtype in ('original', 'amendment', 'new_filer', 'termination')),
  title            text,
  covers_year      int,                           -- calendar year an annual report describes
  report_date      date,                          -- Senate only: the date in the report title
  amendment_number int not null default 0,
  filed_on         date,
  filer_first      text not null,
  filer_last       text not null,
  filer_seat       text,                          -- House only: 'CA31'
  bioguide_id      text references congress.members on delete set null,
  match_method     text,
  format           text not null check (format in ('electronic', 'scanned')),
  status           text not null default 'pending'
                   check (status in ('pending', 'parsed', 'empty', 'scanned', 'failed', 'withdrawn')),
  error            text,
  attempts         int not null default 0,
  parser_version   int,
  parsed_at        timestamptz,
  superseded_by    text references congress.filings on delete set null,
  source_url       text not null,
  discovered_at    timestamptz not null default now()
);
create index filings_member_idx  on congress.filings (bioguide_id, kind, filed_on desc);
create index filings_pending_idx on congress.filings (status) where status in ('pending', 'failed');

-- Transactions exactly as disclosed. Amounts are the *ranges* on the form:
-- Congress never discloses exact values, so neither do we.
create table congress.transactions (
  filing_id       text not null references congress.filings on delete cascade,
  line_no         int  not null,
  owner           text not null check (owner in ('self', 'spouse', 'joint', 'dependent')),
  asset_name      text not null,
  asset_type      text,
  ticker          text,                            -- normalised: 'BRK.B', 'META'
  ticker_reported text,                            -- as written: 'BRK/B', 'FB'
  side            text not null check (side in ('buy', 'sell', 'exchange')),
  is_partial      boolean not null default false,
  traded_on       date not null,
  date_corrected  boolean not null default false,  -- the filed date was impossible
  notified_on     date,
  amount_min      bigint not null check (amount_min >= 0),
  amount_max      bigint check (amount_max >= amount_min),  -- null = open-ended ("Over $50M")
  comment         text,
  row_status      text not null default 'new' check (row_status in ('new', 'amended', 'deleted')),
  is_active       boolean not null default true,   -- false once replaced by an amendment
  primary key (filing_id, line_no)
);
create index transactions_recent_idx on congress.transactions (traded_on desc) where is_active;
create index transactions_ticker_idx on congress.transactions (ticker, traded_on desc) where is_active;

-- Assets and liabilities from annual reports, also as ranges.
create table congress.holdings (
  filing_id  text not null references congress.filings on delete cascade,
  line_no    int  not null,
  kind       text not null check (kind in ('asset', 'liability')),
  name       text not null,
  asset_type text,
  category   text not null,
  owner      text not null check (owner in ('self', 'spouse', 'joint', 'dependent')),
  ticker     text,
  value_min  bigint not null check (value_min >= 0),
  value_max  bigint check (value_max >= value_min),
  primary key (filing_id, line_no)
);

-- --------------------------------------------------------------- context ----
-- One row per ticker with parallel arrays. A 14-year chart is a single-row read
-- instead of 3,500, which matters on hosts that bill per operation.
create table congress.prices (
  ticker       text primary key,
  dates        date[] not null default '{}',
  closes       real[] not null default '{}',       -- split-adjusted
  name         text,
  status       text not null check (status in ('ok', 'not_found')),
  refreshed_at timestamptz not null default now(),
  check (cardinality(dates) = cardinality(closes))
);

create table congress.rollcalls (
  congress    int  not null,
  chamber     text not null check (chamber in ('house', 'senate')),
  number      int  not null,
  held_on     date not null,
  bill        text,
  question    text,
  description text,
  result      text,
  yeas        int,
  nays        int,
  primary key (congress, chamber, number)
);

-- Position n of `positions` is the member's vote on roll call n:
-- 'Y' yea, 'N' nay, 'P' present, 'A' absent, '-' not a member at the time.
create table congress.member_votes (
  bioguide_id text not null references congress.members on delete cascade,
  congress    int  not null,
  chamber     text not null check (chamber in ('house', 'senate')),
  positions   text not null,
  primary key (bioguide_id, congress, chamber)
);

-- ------------------------------------------------------------ operations ----
create table congress.sync_runs (
  id          bigint generated always as identity primary key,
  command     text not null,
  started_at  timestamptz not null default now(),
  finished_at timestamptz,
  status      text not null default 'running' check (status in ('running', 'ok', 'partial', 'failed')),
  stages      jsonb not null default '{}',
  db_queries  int,
  error       text
);

-- ----------------------------------------------------------------- views ----
-- The one definition of "a trade" that every consumer uses. It drops filings
-- replaced by an amendment, rows withdrawn by the filer, and filers who are not
-- members of Congress.
create view congress.trades as
select
  t.filing_id, t.line_no, t.owner, t.asset_name, t.asset_type, t.ticker,
  t.side, t.is_partial, t.traded_on, t.date_corrected, t.notified_on,
  t.amount_min, t.amount_max,
  (t.amount_min + coalesce(t.amount_max, t.amount_min)) / 2 as amount_mid,
  t.comment,
  f.filed_on, f.source_url,
  f.filed_on - t.traded_on as days_to_disclose,
  f.bioguide_id
from congress.transactions t
join congress.filings f on f.id = t.filing_id
where t.is_active and f.superseded_by is null and f.bioguide_id is not null;

-- Net worth per member and year, as a low/high range. Uses the latest version
-- of each year's report. Excludes homes and other items the forms do not ask for.
create view congress.net_worth as
with latest as (
  select distinct on (bioguide_id, covers_year) id, bioguide_id, covers_year, filed_on, source_url
  from congress.filings
  where kind = 'annual' and status = 'parsed' and superseded_by is null
    and bioguide_id is not null and covers_year is not null
  order by bioguide_id, covers_year, filed_on desc, amendment_number desc
)
select
  l.bioguide_id, l.covers_year, l.id as filing_id, l.filed_on, l.source_url,
  coalesce(sum(h.value_min) filter (where h.kind = 'asset'), 0)::bigint as assets_min,
  coalesce(sum(coalesce(h.value_max, h.value_min)) filter (where h.kind = 'asset'), 0)::bigint as assets_max,
  coalesce(sum(h.value_min) filter (where h.kind = 'liability'), 0)::bigint as liabilities_min,
  coalesce(sum(coalesce(h.value_max, h.value_min)) filter (where h.kind = 'liability'), 0)::bigint as liabilities_max,
  bool_or(h.value_max is null) as has_open_ended
from latest l join congress.holdings h on h.filing_id = l.id
group by l.bioguide_id, l.covers_year, l.id, l.filed_on, l.source_url;
