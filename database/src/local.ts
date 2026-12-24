/**
 * Runs a real PostgreSQL server from an npm package: no Docker, no install.
 * Data persists in .data/postgres. Stop it with Ctrl+C.
 */
import { existsSync } from 'node:fs';
import path from 'node:path';
import EmbeddedPostgres from 'embedded-postgres';
import { REPO_ROOT } from './env.ts';
import { migrate } from './migrate.ts';

const PORT = 54329;
const dir = path.join(REPO_ROOT, '.data/postgres');
const server = new EmbeddedPostgres({
  databaseDir: dir,
  user: 'postgres',
  password: 'postgres',
  port: PORT,
  persistent: true,
  initdbFlags: ['--encoding=UTF8', '--locale=C'],
  postgresFlags: ['-c', 'listen_addresses=localhost'],
  onLog: () => undefined,
  onError: (message) => console.error(String(message)),
});

const fresh = !existsSync(path.join(dir, 'PG_VERSION'));
if (fresh) await server.initialise();
await server.start();
if (fresh) await server.createDatabase('congress');

const url = `postgres://postgres:postgres@localhost:${PORT}/congress`;
const applied = await migrate(url);
console.log(`PostgreSQL is running.\n  DATABASE_URL=${url}`);
if (applied.length) console.log(`  Applied migrations: ${applied.join(', ')}`);
console.log('  Press Ctrl+C to stop. Data is kept in .data/postgres.');

const stop = async () => {
  await server.stop();
  process.exit(0);
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
