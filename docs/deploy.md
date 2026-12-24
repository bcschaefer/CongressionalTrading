# Putting it online for free

Three things run separately: a PostgreSQL database, the API, and the website. A daily job keeps the database current. Every step below uses a free plan, and none of them needs a payment card or charges for going over a limit.

| Part | Free host | Limit that matters | At the limit |
|---|---|---|---|
| Database | [Supabase Free](https://supabase.com/pricing) | 500 MB of data, 5 GB of traffic a month | The data takes about 170 MB. Queries are not counted |
| API and website | [Vercel Hobby](https://vercel.com/docs/plans/hobby), two projects | 1 million requests, 10 GB from the origin and 4 hours of computing a month | The feature stops until 30 days have passed |
| Daily sync | GitHub Actions | Free for public repositories | |

Vercel Hobby is for personal, non-commercial use, and the law already forbids commercial use of these reports. Plans change, so check the current terms.

Nothing here has been deployed yet. The API and the production build of the website were tested on one computer; the hosting steps below follow each provider's documentation.

## 1. Database

What matters is how the host meters usage, because that is what took v1 offline at the end of each month. It ran on [Prisma Postgres](https://www.prisma.io/pricing), whose free plan allows a number of operations a month and then stops answering. Supabase does not count queries. It pauses a project after a week without use, which the daily sync prevents.

[Neon](https://neon.com/pricing) also has a free plan, but it allows 100 compute hours a month and then suspends the database. If you choose it, set `API_RECHECK_SECONDS=3600` for the API, so that visitors do not keep it awake.

Free plans have no backups. You do not need one if you keep the `.data/raw` folder: it can rebuild the database (see [handoff.md](handoff.md)).

For Supabase, copy the **session pooler** address and add `?uselibpqcompat=true&sslmode=require` to the end. Then set it as `DATABASE_URL` in your `.env` and load it from your computer:

```bash
pnpm data backfill
```

If you already ran the backfill locally, the files in `.data/raw` are reused and nothing is downloaded twice.

## 2. API

On Vercel, create a second project from this repository with the root directory `api`. Vercel [detects Hono](https://vercel.com/docs/frameworks/backend/hono) through `src/index.ts`. Enable access to files outside the root directory, because the API uses the `database` folder. It needs one variable, `DATABASE_URL`. On Supabase, use the **transaction pooler** here (the same address with port 6543), because a serverless host opens many short connections and the session pooler allows only a few. Open `/health` to see whether it runs, and `/v1/status` to see whether it reaches the database.

Use a database user that can only read:

```sql
create role api_reader login password 'choose-one';
grant usage on schema congress to api_reader;
grant select on all tables in schema congress to api_reader;
alter default privileges in schema congress grant select on tables to api_reader;
```

Through a Supabase pooler this user is called `api_reader.` followed by the project's reference, as in the address you copied.

## 3. Website

On Vercel, set the project's **root directory to `web`**, and allow files outside it. Variables:

- `API_URL`: the address of the API
- `SITE_URL`: `https://insidetrader.app`
- `REPORT_ERRORS_URL` (recommended): where readers can report a mistake. The site makes statements about named people, so give them a way to correct one.

**When replacing v1:** the existing Vercel project still points at `congressional-trading`, which no longer exists. Change the root directory in the same step as merging to `main`, or the deployment fails. The old site stays up until a new deployment succeeds. Remove the old database and API variables afterwards.

## 4. Daily sync

[`sync.yml`](../.github/workflows/sync.yml) runs every morning on GitHub Actions. In the repository settings, under *Secrets and variables → Actions*, add:

- a **secret** `DATABASE_URL`, with write access
- a **variable** `SENATE_EFD_TERMS_ACCEPTED`, set to `yes` if you agree to the terms

Then run it once by hand from the Actions tab, and look at the `senate_list` line.

**The Senate may refuse requests from GitHub's servers.** Its security system blocks networks it distrusts, and this has not been tested from there. If it answers with HTTP 403, do not try to get around it. Run `pnpm data sync` daily from your own computer instead, with the hosted `DATABASE_URL` in `.env`.

GitHub only runs schedules on the default branch, and [turns them off](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows) in public repositories after 60 days without activity. The last step of the workflow is there to prevent that. As a second line of defence, the website shows a notice when either chamber has not been read for three days.

## What happens when something breaks

| Problem | What visitors see |
|---|---|
| The database is down or over its limit | The last known data, from the API's and the website's caches |
| The API is down | The last known data for pages visited before, and a "try again" page for others |
| The sync fails, or stops | After three days, a notice saying which chamber is out of date and since when. This works even if only the Senate fails |
| The API is down during a build | Nothing. Builds do not use it |

## Last resort: your own Linux server

Nothing in the code depends on the hosts above. On a server with Node.js 22.13 and PostgreSQL 15 or newer, put the settings in `.env`, then:

- load the data with `pnpm data backfill`
- keep `pnpm --filter @ct/api start` and, after `pnpm --filter @ct/web build`, `pnpm --filter @ct/web start` running with systemd
- run `pnpm data sync` once a day with cron
- put a web server with HTTPS in front of port 3000. The API does not need to be reachable from outside
