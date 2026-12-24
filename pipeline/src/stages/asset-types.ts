import type { Database } from '@ct/database';

/**
 * Many House reports for 2013 to 2017 do not say what kind of asset an item is.
 * Members tend to list the same assets every year, so their later reports do:
 * first the same member's, then anyone's if at least 80% of them agree. Tested
 * on 2017 and 2018, where the answer is known, 97% came out right.
 * An option has the same name as its share, so options are left out.
 * `asset_type` stays empty, so it is always visible that the form did not say.
 */
export async function fillAssetTypes(db: Database) {
  const [row] = await db.query<{ changed: number; unknown: number }>(`
    with item as materialized (
      select h.filing_id, h.line_no, f.bioguide_id, h.asset_type, h.category, regexp_replace(lower(regexp_replace(h.name, '^.* > ', '')), '[^a-z0-9]+', '', 'g') as key
      from congress.holdings h join congress.filings f on f.id = h.filing_id where f.chamber = 'house' and h.kind = 'asset'),
    own as (select bioguide_id, key, mode() within group (order by category) as category from item where asset_type is not null and category <> 'Options' and key <> '' group by 1, 2),
    anyone as (
      select key, category from (
        select key, category, count(*) as n, sum(count(*)) over (partition by key) as total from item where asset_type is not null and category <> 'Options' and length(key) >= 6 group by 1, 2) counted
      where n >= total * 0.8),
    answer as (
      select i.filing_id, i.line_no, i.category as before, coalesce(o.category, a.category, i.category) as category
      from item i left join own o using (bioguide_id, key) left join anyone a using (key) where i.asset_type is null),
    changed as (
      update congress.holdings h set category = w.category from answer w
      where w.category <> w.before and h.filing_id = w.filing_id and h.line_no = w.line_no returning 1)
    select (select count(*) from changed) as changed, (select count(*) from answer where category = 'Other') as unknown`);
  return row!;
}
