import { Analytics } from '@vercel/analytics/next';
import type { Metadata, Viewport } from 'next';
import { Newsreader } from 'next/font/google';
import Link from 'next/link';
import { connection } from 'next/server';
import type { ReactNode } from 'react';
import type { Status } from '@ct/api/contract';
import { Search } from '@/components/search';
import { api } from '@/lib/api';
import { formatDate, staleNotice } from '@/lib/format';
import './globals.css';

// The optical-size axis keeps small print sturdy and headlines fine.
const newsreader = Newsreader({ subsets: ['latin'], axes: ['opsz'], variable: '--font' });
const description = 'Every stock trade that members of the U.S. Congress have disclosed, read from the official House and Senate filings.';

export const metadata: Metadata = {
  metadataBase: new URL(process.env.SITE_URL ?? 'https://insidetrader.app'),
  title: { default: 'InsideTrader: stock trades by members of Congress', template: '%s | InsideTrader' },
  description,
  openGraph: { siteName: 'InsideTrader', type: 'website', description },
};
// Light only, on purpose: the site does not follow the system's dark mode.
export const viewport: Viewport = { colorScheme: 'only light', themeColor: '#EEF3EC' };

export default async function RootLayout({ children }: { children: ReactNode }) {
  // Pages are rendered on request from cached API answers. Nothing is rendered
  // during the build, so a build can never fail because the API is down.
  await connection();
  const status = await api<Status>('/status').catch(() => null);
  const notice = status && staleNotice(status.sources, new Date());
  const updated = status?.sources.map((source) => source.updatedAt ?? '').sort().at(-1);
  return (
    <html lang="en" className={newsreader.variable}>
      <body>
        <a className="skip" href="#content">Skip to content</a>
        <header className="top">
          <div className="wrap">
            <Link className="brand" href="/">InsideTrader</Link>
            <nav aria-label="Main">
              <Link href="/trades">Trades</Link>
              <Link href="/members">Members</Link>
              <Link href="/stocks">Stocks</Link>
              <Link href="/about">About the data</Link>
            </nav>
            <Search />
          </div>
        </header>
        {notice && <p className="notice"><span className="wrap">{notice}</span></p>}
        <main id="content" className="wrap">{children}</main>
        <footer>
          <div className="wrap">
            <p>{updated ? `Updated ${formatDate(updated)}. ` : ''}A trade is not evidence of wrongdoing. Not financial advice.</p>
            <p><Link href="/about">Sources and limits</Link><a href="/report.pdf">2025 research report (PDF)</a><a href="https://github.com/bcschaefer/CongressionalTrading">Source code</a></p>
          </div>
        </footer>
        <Analytics />
      </body>
    </html>
  );
}
