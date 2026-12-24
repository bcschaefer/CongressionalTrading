import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import pg from 'pg';
import { REPO_ROOT } from './env.ts';

const MIGRATIONS = path.join(REPO_ROOT, 'database/migrations');

/** Applies every migration that has not run yet, each in its own transaction. */
export async function migrate(url: string): Promise<string[]> {
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    // Only one migrator at a time, even if two deploys start together.
    await client.query('select pg_advisory_lock(727001)');
    await client.query('create schema if not exists congress');
    await client.query(
      'create table if not exists congress.migrations (name text primary key, applied_at timestamptz not null default now())'
    );
    const done = new Set(
      (await client.query<{ name: string }>('select name from congress.migrations')).rows.map((row) => row.name)
    );
    const pending = (await readdir(MIGRATIONS)).filter((file) => file.endsWith('.sql') && !done.has(file)).sort();
    for (const file of pending) {
      const sql = await readFile(path.join(MIGRATIONS, file), 'utf8');
      try {
        await client.query('begin');
        await client.query(sql);
        await client.query('insert into congress.migrations (name) values ($1)', [file]);
        await client.query('commit');
      } catch (error) {
        await client.query('rollback');
        throw new Error(`Migration ${file} failed: ${(error as Error).message}`, { cause: error });
      }
    }
    return pending;
  } finally {
    await client.end();
  }
}
