import pg from 'pg';
import { databaseUrl } from './env.ts';

export { loadEnv, databaseUrl, REPO_ROOT } from './env.ts';
export { migrate } from './migrate.ts';

// Dates come back as plain 'YYYY-MM-DD' strings. Turning them into JS Date
// objects shifts them by a day in any timezone west of UTC.
pg.types.setTypeParser(pg.types.builtins.DATE, (value) => value);
// bigint -> number is safe here: disclosed amounts are far below 2^53.
pg.types.setTypeParser(pg.types.builtins.INT8, (value) => Number(value));
pg.types.setTypeParser(1182 as never, (value: string) => (value === '{}' ? [] : value.slice(1, -1).split(',')));

export type Row = Record<string, unknown>;

/** A thin wrapper around a pg pool that counts queries, so usage is measurable. */
export class Database {
  readonly pool: pg.Pool;
  queries = 0;

  constructor(url = databaseUrl(), max = 5) {
    this.pool = new pg.Pool({
      connectionString: url,
      max,
      idleTimeoutMillis: 10_000,
      connectionTimeoutMillis: 10_000,
    });
    // An idle connection dropped by the host must not crash the process.
    this.pool.on('error', () => undefined);
  }

  async query<T extends object = Row>(text: string, values: unknown[] = []): Promise<T[]> {
    this.queries += 1;
    return (await this.pool.query(text, values)).rows as T[];
  }

  async one<T extends object = Row>(text: string, values: unknown[] = []): Promise<T | null> {
    return (await this.query<T>(text, values))[0] ?? null;
  }

  async transaction<T>(work: (query: Database['query']) => Promise<T>): Promise<T> {
    const client = await this.pool.connect();
    const query: Database['query'] = async (text, values = []) => {
      this.queries += 1;
      return (await client.query(text, values)).rows as never;
    };
    try {
      await client.query('begin');
      const result = await work(query);
      await client.query('commit');
      return result;
    } catch (error) {
      await client.query('rollback').catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  }

  close(): Promise<void> {
    return this.pool.end();
  }
}
