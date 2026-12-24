# Congressional Trading

Every stock trade and annual financial report that members of the U.S. Congress have filed electronically since 2012, read from the official House and Senate sites into your own PostgreSQL database, with an API and a website on top. The website runs at [insidetrader.app](https://insidetrader.app).

## Load the data into your own database

You need [Node.js 22.13 or newer](https://nodejs.org) and 2 GB of free disk space. There is no database to install.

```bash
corepack enable
```
```bash
pnpm install
```
```bash
cp .env.example .env
```

Read the [Senate's terms](https://efdsearch.senate.gov/search/home/). If you agree, set `SENATE_EFD_TERMS_ACCEPTED=yes` in `.env`. Without it, everything except Senate reports is loaded.

Start a local database, and leave it running:

```bash
pnpm db:local
```

In a second terminal, load everything. Allow about 45 minutes, most of it for the Senate, whose site only tolerates slow loading. If you stop it, the next run continues where it left off:

```bash
pnpm data backfill
```

Then start the API and the website, and open http://localhost:3000:

```bash
pnpm dev
```

[docs/handoff.md](docs/handoff.md) covers the same steps in detail, with the numbers you should end up with and example queries.

## How it fits together

```
House Clerk, Senate, Voteview,        ┌──────────┐      ┌──────────┐      ┌─────────┐      ┌─────────┐
congress-legislators, Yahoo   ──────► │ pipeline │ ───► │ database │ ───► │   api   │ ───► │   web   │
                                      └──────────┘ SQL  └──────────┘ SQL  └─────────┘ JSON └─────────┘
```

| Folder | What it does | What it knows about |
|---|---|---|
| [`database/`](database) | Tables, views and migrations, in plain SQL | nothing else |
| [`pipeline/`](pipeline) | Downloads and reads filings | the database |
| [`api/`](api) | Read-only JSON over HTTP, cached | the database |
| [`web/`](web) | The website and its charts | the API only |

Each part can be used without the ones to its right. If you only want the data, stop after `pnpm data backfill`. The website shares just one file with the API, the types in [`api/src/contract.ts`](api/src/contract.ts).

## Commands

| Command | |
|---|---|
| `pnpm data backfill` | Load everything since 2012. Safe to stop and repeat. |
| `pnpm data sync` | Load what is new. Run it daily. Takes under a minute. |
| `pnpm data status` | Show what has been loaded and how recent runs went. |
| `pnpm data reparse` | Read the downloaded filings again after changing a parser, and match them to members again. |
| `pnpm test`, `pnpm typecheck`, `pnpm lint` | Checks. The tests start their own temporary database. |

## More

- [docs/handoff.md](docs/handoff.md): step by step, for someone new
- [docs/data.md](docs/data.md): sources, tables, and the rules used to clean the data
- [docs/deploy.md](docs/deploy.md): putting it online
- [docs/v1-audit.md](docs/v1-audit.md): what was wrong with the first version

Federal law forbids using these reports for commercial purposes (except by news media informing the public), for credit ratings, or to solicit money: see [5 U.S.C. § 13107](https://www.law.cornell.edu/uscode/text/5/13107). A disclosed trade is not evidence of wrongdoing, and nothing here is financial advice.
