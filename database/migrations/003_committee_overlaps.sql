-- Trades in an industry that the member's committee oversaw at the time.
-- Two facts are needed for each trade date: who sat on which committee, and
-- what the company does. Where either is uncertain, the trade is left out.

-- Every usable version of the public committee list that has been read.
create table congress.committee_versions (
  commit_sha text primary key,
  listed_on  date not null,
  usable     boolean not null,
  seats      int not null
);
comment on table congress.committee_versions is 'usable = false: the list was being rebuilt (as at the start of a Congress) and was skipped.';

-- One row per unbroken stretch during which every usable version named the member.
create table congress.committee_service (
  committee_id text not null,
  bioguide_id  text not null references congress.members on delete cascade,
  first_seen   date not null,
  last_seen    date not null,
  primary key (committee_id, bioguide_id, first_seen),
  check (last_seen >= first_seen)
);
create index on congress.committee_service (bioguide_id);

-- Curated lists, loaded from pipeline/data/*.csv.
create table congress.industries (industry text primary key, label text not null);
create table congress.companies (
  ticker     text primary key,
  company    text not null,
  industry   text not null references congress.industries,
  name_match text not null,
  since      date
);
comment on column congress.companies.name_match is 'Tickers are reused. The asset name on the form must also match this pattern.';
comment on column congress.companies.since is 'Set when the company was in a different business before this date.';
create table congress.committee_industries (
  committee_id text not null,
  industry     text not null references congress.industries,
  rule_text    text not null,
  source_url   text not null,
  primary key (committee_id, industry)
);

-- Every purchase or sale of a listed company's shares or options, with its industry.
create view congress.industry_trades as
select t.*, c.company, c.industry
from congress.trades t
join congress.companies c on c.ticker = t.ticker and t.asset_name ~* c.name_match and (c.since is null or t.traded_on >= c.since)
where t.side in ('buy', 'sell') and not t.date_corrected
  and coalesce(t.asset_type, 'Stock') in ('ST', 'Stock', 'OP', 'Stock Option');

-- The same trades, limited to members who sat on a committee that oversees the
-- industry on the day of the trade. A seat in the newest list counts as current.
create view congress.committee_trades as
select t.*, s.committee_id
from congress.industry_trades t
join congress.committee_industries o using (industry)
join congress.committee_service s on s.committee_id = o.committee_id and s.bioguide_id = t.bioguide_id
  and t.traded_on >= s.first_seen
  and (t.traded_on <= s.last_seen or s.last_seen = (select max(listed_on) from congress.committee_versions where usable));

-- The trades shown to readers: a committee link plus at least one more fact.
--   late:        first disclosed more than 45 days after the trade
--   is_first:    the member's first in any company listed for this industry,
--                after 20 or more other trades over a year or longer
--   is_largest:  a higher amount range than each of 20 or more earlier trades
-- Only what was known on the day counts: later trades never change an earlier row.
create view congress.committee_overlaps as
with history as (
  select bioguide_id, filing_id, line_no,
    count(*) over earlier as earlier_trades,
    max(amount_min) over earlier as earlier_largest,
    min(traded_on) over (partition by bioguide_id) as first_traded_on
  from congress.trades
  window earlier as (partition by bioguide_id order by traded_on range between unbounded preceding and interval '1 day' preceding)
),
-- "First" is a claim about a person, so anything that might be an earlier trade
-- counts against it: bonds, funds, and assets listed by name without a ticker.
entered as (
  select t.bioguide_id, c.industry, min(t.traded_on) as first_on
  from congress.trades t
  join congress.companies c on c.ticker = t.ticker or (t.ticker is null and t.asset_name ~* c.name_match)
  group by 1, 2
),
-- After a trade report that could not be read, nothing can be called first or largest.
unread as (
  select bioguide_id, min(coalesce(filed_on, date '2012-01-01')) as since
  from congress.filings
  where kind = 'ptr' and status not in ('parsed', 'empty') and superseded_by is null
  group by 1
),
facts as (
  select t.*, h.earlier_trades,
    coalesce(t.days_to_disclose > 45, false) as is_late,
    h.earlier_trades >= 20 and t.traded_on - h.first_traded_on >= 365 and t.traded_on <= e.first_on and complete as is_first,
    h.earlier_trades >= 20 and t.amount_min > h.earlier_largest and complete as is_largest
  from congress.committee_trades t
  join history h using (bioguide_id, filing_id, line_no)
  join entered e using (bioguide_id, industry)
  left join unread u using (bioguide_id)
  cross join lateral (select u.since is null or u.since > t.disclosed_on as complete) as record
)
select * from facts where is_late or is_first or is_largest;
