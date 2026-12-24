import { existsSync } from 'node:fs';
import path from 'node:path';
import type { NextConfig } from 'next';

// All packages share the .env at the repository root.
const env = path.join(import.meta.dirname, '../.env');
if (existsSync(env)) process.loadEnvFile(env);

const config: NextConfig = {
  outputFileTracingRoot: path.join(import.meta.dirname, '..'),
  images: { remotePatterns: [{ protocol: 'https', hostname: 'unitedstates.github.io', pathname: '/images/congress/**' }] },
  // Browser requests go through the website, so visitors never need the API's address.
  rewrites: async () => [{ source: '/api/:path*', destination: `${process.env.API_URL ?? 'http://localhost:8787'}/v1/:path*` }],
  // Addresses used by the first version of the site.
  redirects: async () => [
    { source: '/representatives', destination: '/members', permanent: true },
    { source: '/congressman/:id', destination: '/members/:id', permanent: true },
    { source: '/report', destination: '/report.pdf', permanent: true },
  ],
};
export default config;
