# The data

## Sources

| What | Where | Notes |
|---|---|---|
| House filings | [disclosures-clerk.house.gov](https://disclosures-clerk.house.gov/FinancialDisclosure) | A ZIP index per year, and one PDF per filing |
| Senate filings | [efdsearch.senate.gov](https://efdsearch.senate.gov/search/) | Terms must be accepted. Web pages, not PDFs |
| Members, terms, committees | [congress-legislators](https://github.com/unitedstates/congress-legislators) | |
| Who sat on which committee, and when | Every version of that list since November 2012 | Public domain. From GitHub |
| What a committee oversees | [House Rule X](https://www.govinfo.gov/content/pkg/HMAN-119/html/HMAN-119-pg463.htm), [Senate Rule XXV](https://www.rules.senate.gov/rules-of-the-senate) | Quoted in `pipeline/data/committees.csv` |
| Votes | [Voteview](https://voteview.com/data) | |
| Prices | Yahoo Finance chart endpoint | Unofficial. Daily closes, adjusted for splits |

Requests are limited to six at a time for the House and two a second for the Senate. The Senate blocks networks that load faster.

## Tables (schema `congress`)

| Table | One row is |
|---|---|
| `members`, `member_terms` | A person; a term they served |
| `committees`, `committee_members` | A committee; a current seat on it |
| `committee_service` | A stretch of time during which a member sat on a committee |
| `committee_versions` | A version of the public committee list that was read |
| `industries`, `companies`, `committee_industries` | The curated lists in [`pipeline/data`](../pipeline/data) |
| `filings` | A document, whether or not it could be read. `status` says which |
| `transactions` | A trade, exactly as filed, including rows that were later corrected |
| `holdings` | An asset or debt from an annual report |
| `prices` | A ticker, with its whole history as two arrays |
| `rollcalls`, `member_votes` | A vote; all of a member's votes in one Congress as a string |
| `sync_runs` | One run of the pipeline |
| **`trades`** (view) | A trade that counts: current, not withdrawn, filed by a member |
| **`committee_trades`** (view) | A trade in an industry that the member's committee oversaw on that day |
| **`committee_overlaps`** (view) | One of those with at least one more fact. This is what the website lists |
| **`net_worth`** (view) | Estimated net worth of a member for a year, with the lowest and highest possible value |

The full definitions, with comments, are in [`database/migrations`](../database/migrations).

## Rules

**Amounts stay ranges.** The forms ask for a bracket such as "$1,001 to $15,000". Nothing in the database pretends to be more exact. `trades.amount_mid` is the middle of the bracket. It is used for sorting and is never shown.

**Corrections.** Counting an amended report next to its original counts trades twice.
- A Senate amendment is a new copy of the whole report, so it replaces the earlier version. The two are linked by member, date (within three days) and matching trades.
- In House reports, single rows are marked "Amended" or "Deleted". The row they correct is found by comparing asset, type, date, amount and owner, and is set to `is_active = false`.
- For annual reports, the newest version counts, unless it lists less than half of the assets of another version. Those are partial amendments.

**Who filed it.** First name, last name and (in the House) state must all agree with someone in office at the time. Nicknames and legal names are listed in [`match.ts`](../pipeline/src/stages/match.ts). If the name only almost fits, or fits two people, the filing stays unmatched and is reported. This is strict because candidates file annual reports too, and a looser rule, tried while building this version, gave 76 of their reports to members with similar names. `match_method` records how each match was made.

**Impossible dates.** A trade dated in the future or after its own report has a typing error in the year. The year is taken from the filing date, and `date_corrected` is set.

**Tickers.** `ticker_reported` is what the filer wrote. `ticker` uses one spelling (`BRK.B`) and follows renames (`FB` to `META`), listed in [`ticker-renames.ts`](../pipeline/src/lib/ticker-renames.ts). Mergers are not followed.

**Late** means disclosed more than 45 days after the trade. It is not a finding that the law was broken: extensions are not visible in the filings.
- The wait ends on the day a trade was *first* disclosed (`disclosed_on`), even if the report was corrected later (`filed_on`). Counting from the correction made 2,116 Senate and 286 House trades look late that had been disclosed on time. For one senator it turned 121 late trades into 789.
- `days_to_disclose` is empty when the trade date had to be repaired, or when a correction refers to an earlier report that cannot be read. A guess must not make anyone late.

Be careful with totals: a single report can dominate them. In the year to December 24, 2026, two reports made up 86% of all late trades (one lists 3,013 trades going back to 2019). A trade can also look late because it was first reported on paper, which is not read.

## Net worth

`net_worth.net_estimate` is the middle of each reported range, added up, assets minus debts. This is the same as the middle between the lowest and the highest possible net worth, which news organizations and research groups commonly use. An item reported only as "over $1,000,000" has no middle. It counts at that amount, and `has_open_ended` is set, so the true figure may be higher. `assets_min`, `assets_max`, `liabilities_min` and `liabilities_max` keep the limits the forms allow.

House reports for 2013 to 2017 often do not say what kind of asset an item is. `asset_type` stays empty there. `category` is filled in from three places, in this order: the same member's later reports, other members' reports if at least 80% of them agree, and a ticker at the end of the name. On items whose kind is known, the first two were right 97% of the time and the last 94%.

## Against the market

A trade's edge is the stock's price move over the 90 days after it, minus the move of SPY (an S&P 500 fund) over the same days, in percentage points, without dividends. For a sale the sign is turned around. Options, bonds, trades without a ticker or prices, corrected dates and trades from the last 90 days are left out. `market.edge` for a member is the median over their trades. It is null below 20 different trades (ticker, day and side) on 10 different days. With less than that the top of the list is mostly chance: a minimum of 10 reported trades would put sales of a single stock on three days, reported on 12 lines, in first place. The figure is worked out on each new sync, not stored (`api/src/queries.ts`).

## Trades overlapping with committee work

The view `committee_overlaps` lists facts, not findings. A trade is in it only if all of this holds:

1. **The member sat on the committee that day.** Someone counts as serving only between two complete lists that both name them. Lists with fewer than 1,200 seats were being rebuilt and are skipped. A seat that ends early in a new Congress ends on January 3, because old lists stay up for weeks.
2. **The committee oversees the industry** by the rules of its chamber. Each link in `committees.csv` quotes the words it rests on. Committees that touch nearly every industry, such as Appropriations, have no links.
3. **The company is in the industry.** `companies.csv` holds 200 companies from the S&P 500 list of December 2026. The asset name must match as well as the ticker, because tickers are reused: WTW was Weight Watchers before it was Willis Towers Watson. `since` is set where a company was in a different business before. Only shares and options count.
4. **At least one more fact:** disclosed after more than 45 days; the member's first trade in any company listed for that industry, after 20 or more other trades over a year; or a higher amount range than each of 20 or more earlier trades. The last two are not used after a trade report that could not be read.

Before changing a list or a rule, remember that each row is a statement about a named person. When in doubt, leave the trade out. On December 24, 2026 the view held 195 trades by 56 members. The date, company and amount of all 195 were compared with the original filings and agreed.

What it cannot do: cover smaller companies, see hearings or bills, or know why someone traded. The industry list covers today's companies, so trades in companies that have since been bought or renamed can be missing. The rules quoted are today's, also for older trades.

## Known limits

- **Scanned reports are not read.** About 29% of House and 25% of Senate trade reports are images of paper forms. They are recorded with a link, and the website shows how many each member has.
- **A few trades may be counted twice.** 217 of 74,505 rows are repeated word for word in a second filing by the same member without being marked as a correction. They could be mistakes or separate trades, so they are kept.
- **Repeats within one filing are kept** (about 2,700 rows). They are usually the same trade in several accounts.
- **Withdrawn reports.** Ten Senate annual reports are still listed but can no longer be opened.
- **Delisted companies have no prices.** About a quarter of the tickers, making up roughly a tenth of the trades.
- **Net worth is usually too low for homeowners.** The forms leave out personal homes and government retirement accounts, but ask for the mortgages on those homes. For 82 of the 504 members in office with an estimate it is below zero.
- **A share of a property can come with the whole mortgage.** Some members list 20% of a building as the asset and the full loan as the debt.
- **Not every asset has a kind.** About 21,000 items in House reports for 2013 to 2017 do not say what they are, and the website shows them as "Type not stated".
