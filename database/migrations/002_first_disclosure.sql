-- An amended report has a later filing date than the original. Counting the wait
-- from it made trades look late that had been disclosed on time. This column
-- keeps the date a trade was first disclosed, when that was in an earlier report.
alter table congress.transactions add column first_filed_on date;
comment on column congress.transactions.first_filed_on is
  'Set by the amendments stage when an earlier report already disclosed this trade. Null means: disclosed by its own filing.';

create index on congress.filings (superseded_by) where superseded_by is not null;

drop view congress.trades;
create view congress.trades as
select
  t.filing_id, t.line_no, t.owner, t.asset_name, t.asset_type, t.ticker,
  t.side, t.is_partial, t.traded_on, t.date_corrected, t.notified_on,
  t.amount_min, t.amount_max,
  (t.amount_min + coalesce(t.amount_max, t.amount_min)) / 2 as amount_mid,
  t.comment,
  f.filed_on, f.source_url,
  coalesce(t.first_filed_on, f.filed_on) as disclosed_on,
  -- Unknown when the trade date had to be repaired, and when a correction refers
  -- to an earlier report that could not be read. A guess must not make anyone late.
  case when t.date_corrected then null
    when t.first_filed_on is not null then t.first_filed_on - t.traded_on
    when f.chamber = 'house' and t.row_status = 'amended' then null
    when f.chamber = 'senate' and f.amendment_number > 0
      and not exists (select 1 from congress.filings o where o.superseded_by = f.id) then null
    else f.filed_on - t.traded_on end as days_to_disclose,
  f.bioguide_id
from congress.transactions t
join congress.filings f on f.id = t.filing_id
where t.is_active and f.superseded_by is null and f.bioguide_id is not null;
