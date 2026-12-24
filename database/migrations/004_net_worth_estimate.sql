-- One estimate per year instead of only a lowest and a highest possible value:
-- the middle of each reported range, assets minus debts. An item reported only
-- as "over" an amount has no middle, so it counts at that amount.
create or replace view congress.net_worth as
with latest as (
  select distinct on (bioguide_id, covers_year) id, bioguide_id, covers_year, filed_on, source_url
  from congress.filings
  where kind = 'annual' and status = 'parsed' and superseded_by is null
    and bioguide_id is not null and covers_year is not null
  order by bioguide_id, covers_year, filed_on desc, amendment_number desc
),
sums as (
  select
    l.bioguide_id, l.covers_year, l.id as filing_id, l.filed_on, l.source_url,
    coalesce(sum(h.value_min) filter (where h.kind = 'asset'), 0)::bigint as assets_min,
    coalesce(sum(coalesce(h.value_max, h.value_min)) filter (where h.kind = 'asset'), 0)::bigint as assets_max,
    coalesce(sum(h.value_min) filter (where h.kind = 'liability'), 0)::bigint as liabilities_min,
    coalesce(sum(coalesce(h.value_max, h.value_min)) filter (where h.kind = 'liability'), 0)::bigint as liabilities_max,
    bool_or(h.value_max is null) as has_open_ended
  from latest l join congress.holdings h on h.filing_id = l.id
  group by l.bioguide_id, l.covers_year, l.id, l.filed_on, l.source_url
)
select *,
  (assets_min + assets_max) / 2 as assets_estimate,
  (liabilities_min + liabilities_max) / 2 as liabilities_estimate,
  (assets_min + assets_max - liabilities_min - liabilities_max) / 2 as net_estimate
from sums;
