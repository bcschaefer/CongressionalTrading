import { databaseUrl } from './env.ts';
import { migrate } from './migrate.ts';

const applied = await migrate(databaseUrl());
console.log(applied.length ? `Applied: ${applied.join(', ')}` : 'Database is already up to date.');
