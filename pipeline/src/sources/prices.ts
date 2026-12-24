import { HttpError, request } from '../lib/http.ts';

export type PriceSeries = { name: string | null; dates: string[]; closes: number[] };

type ChartResponse = {
  chart: {
    result?: [{
      meta: { longName?: string; shortName?: string; gmtoffset?: number };
      timestamp?: number[];
      indicators: { quote: [{ close?: (number | null)[] }] };
    }];
  };
};

/**
 * Daily split-adjusted closes from Yahoo's public chart endpoint. It is
 * unofficial; to change provider, this function is the only thing to replace.
 */
export async function loadPrices(ticker: string, from: string): Promise<PriceSeries | null> {
  const symbol = ticker.replace('.', '-');
  const start = Math.floor(Date.parse(from) / 1000);
  const end = Math.floor(Date.now() / 1000) + 86_400;
  try {
    const response = await request(
      `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?period1=${start}&period2=${end}&interval=1d`,
      { headers: { 'user-agent': 'Mozilla/5.0' }, retries: 3 }
    );
    const result = ((await response.json()) as ChartResponse).chart.result?.[0];
    const closes = result?.indicators.quote[0].close;
    if (!result?.timestamp || !closes) return null;
    const series: PriceSeries = { name: result.meta.longName ?? result.meta.shortName ?? null, dates: [], closes: [] };
    result.timestamp.forEach((time, index) => {
      const close = closes[index];
      if (close == null || close <= 0) return;
      const date = new Date((time + (result.meta.gmtoffset ?? 0)) * 1000).toISOString().slice(0, 10);
      if (date === series.dates.at(-1)) series.closes[series.closes.length - 1] = close;
      else {
        series.dates.push(date);
        series.closes.push(close);
      }
    });
    return series.dates.length ? series : null;
  } catch (error) {
    if (error instanceof HttpError && (error.status === 404 || error.status === 400)) return null;
    throw error;
  }
}
