import { serve } from '@hono/node-server';
import app from './index.ts';

const port = Number(process.env.PORT ?? process.env.API_PORT ?? 8787);
serve({ fetch: app.fetch, port }, () => console.log(`API listening on http://localhost:${port}`));
