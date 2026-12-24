# What was wrong with the first version

Findings from reading the v1 code, its GitHub Actions history, and its production database (read-only), in December 2026. v1 is still in the git history, up to commit `f6ffd44`.

## The site went down at the end of the month

**Cause.** The database plan allowed a fixed number of operations per month. When they ran out, every query failed until the first of the next month. In August 2026, every House sync from the 17th to the 31st failed, and September 1 worked again.

**Why it ran out.** Each daily sync checked filings one at a time, with one or two queries for each of thousands of known filings. That is an estimated 4,500 operations a day, before any visitor arrived. Every page view then added more, including a check of the database's health.

**Now.** The sync reads its ledger in one query and writes in batches: 35 queries a day. The API answers from memory until new data arrives. If the database goes away, visitors see the last known data.

A separate date bug appeared on the same days: "one month before March 31" became March 3, because JavaScript rolls February 31 over.

## Updates had stopped without anyone noticing

GitHub disabled the sync on November 13, 2026, 60 days after the last commit. The site kept showing old data with no sign of it. The Senate sync only looked back 30 days, so filings from a longer gap would have been lost for good.

**Now.** The workflow renews its own schedule, the site says so when either chamber has not been read for three days, and a sync goes back to 45 days before the last one that worked.

## Senate data

- **Former senators were never requested.** The Senate lists them separately. 718 trade reports and 452 annual reports were missing.
- **Amended reports were counted together with the originals.**
- **Failures were hidden.** The workflow was set to continue on errors, so failed Senate runs were shown as successful.
- **Three imports overlapped.** The same trades were stored as `P`, `PURCHASE` and `purchase`. About 5,700 rows were in groups that look like duplicates.
- Net worth used the filing year for senators but the covered year for representatives.

## House data

- **2,470 trades had amounts that cannot be amounts,** such as −900.28. They look like profit figures from an earlier import.
- **5,805 rows were exact repeats.**
- **All 432 annual reports filed in 2026 were missing.** The House files them under 2025, the year they cover, but the sync only opened the newest year.
- **Filings were given to the wrong people or dropped.** Names were compared with all 12,768 people who ever served, and the first match won. 1,431 filings were marked "member not found".
- 3,337 PDFs were marked unreadable without separating scanned images from parser errors.

## Charts and pages

- Totals such as "$301,661,538" were added up from the middle of wide brackets and shown as if exact.
- Red meant both "sale" and "Republican".
- Stock pages put a dot on the price line for each trade, which hid the line and piled up where trading was heaviest.
- Some charts stayed empty until the pointer moved over them, and the ticker chart had to be scrolled sideways.
- Every page loaded its data in the browser, and one failed health check replaced the whole site with an outage notice.
- Homepage figures such as "47,000+" were typed in by hand.

**Removed: "Potential Conflicts".** It linked 27,483 trades to only 50 bills. One bill, about sharing government source code, was linked to 809 trades. The project's own research report found these links to be false matches, so showing them next to real people's names was not fair to them. Member pages list committees instead.

## Code

- Website, API, data loading and database were one application that all used the same database client. Pages downloaded and parsed PDFs, and called other sites, while visitors waited.
- No tests, and no database indexes apart from the primary keys. Dates were stored as text and money as floating point.
- Loading the data from scratch needed packages that were not listed, a file from one person's Downloads folder, and scripts in an undocumented order.

## About the 2025 research report

The report (`web/public/report.pdf`) is unchanged. It was based on 5,202 House trades for 2025. This version finds 8,605 for that year. Part of the difference is reports that were filed later, but v1's duplicated and missing filings also affect any result based on it. The findings should be recalculated before anyone relies on them.
