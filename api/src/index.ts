import { Database, loadEnv } from '@ct/database';
import { createApp } from './create-app.ts';

loadEnv();

/** The app with its real database, for serverless hosts that import a handler. */
const app = createApp(new Database(), {
  corsOrigins: (process.env.API_CORS_ORIGINS ?? '').split(',').map((origin) => origin.trim()).filter(Boolean),
});
export default app;
