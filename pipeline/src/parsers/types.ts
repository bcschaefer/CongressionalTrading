import type { Owner } from '../lib/values.ts';

/** Bump when a parser changes; `pnpm data reparse` then re-reads older filings. */
export const PARSER_VERSION = 3;

export type Transaction = {
  owner: Owner;
  assetName: string;
  assetType: string | null;
  tickerReported: string | null;
  ticker: string | null;
  side: 'buy' | 'sell' | 'exchange';
  isPartial: boolean;
  tradedOn: string;
  dateCorrected: boolean;
  notifiedOn: string | null;
  amountMin: number;
  amountMax: number | null;
  comment: string | null;
  rowStatus: 'new' | 'amended' | 'deleted';
};

export type Holding = {
  kind: 'asset' | 'liability';
  name: string;
  assetType: string | null;
  category: string;
  owner: Owner;
  ticker: string | null;
  valueMin: number;
  valueMax: number | null;
};

/** `problems` lists rows the parser saw but could not read. Never drop silently. */
export type Parsed<T> = { rows: T[]; problems: string[] };
