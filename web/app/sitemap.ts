import type { MetadataRoute } from 'next';
import type { MemberSummary, TickerFlow } from '@ct/api/contract';
import { api } from '@/lib/api';

export const dynamic = 'force-dynamic';

/** If the API is down this still lists the main pages. In v1 it broke the build. */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const site = process.env.SITE_URL ?? 'https://insidetrader.app';
  const [members, stocks] = await Promise.all([api<MemberSummary[]>('/members').catch(() => []), api<TickerFlow[]>('/stocks').catch(() => [])]);
  return [
    ...['', '/trades', '/members', '/stocks', '/about'].map((path) => ({ url: site + path })),
    ...(members ?? []).filter((member) => member.trades > 0).map((member) => ({ url: `${site}/members/${member.id}`, lastModified: member.lastTradedOn ?? undefined })),
    ...(stocks ?? []).map((stock) => ({ url: `${site}/stocks/${stock.ticker}`, lastModified: stock.lastTradedOn })),
  ];
}
