/**
 * The API's response shapes: the only thing the website and API share.
 * This file has no imports, so any other client can copy it as is.
 *
 * Money is always a range. `max: null` means the form had no upper limit.
 */
export type Range = { min: number; max: number | null };
export type Side = 'buy' | 'sell' | 'exchange';
export type Chamber = 'house' | 'senate';

export type MemberRef = { id: string; name: string; party: string | null; chamber: Chamber; state: string; district: number | null; inOffice: boolean };

export type Trade = {
  id: string;
  member: MemberRef;
  owner: 'self' | 'spouse' | 'joint' | 'dependent';
  asset: string;
  assetType: string | null;
  ticker: string | null;
  side: Side;
  partial: boolean;
  tradedOn: string;
  /** The filed date was impossible and was repaired. */
  dateCorrected: boolean;
  /** When the trade was first disclosed. If it was corrected later, `correctedOn` is the date of the report linked here. */
  filedOn: string | null;
  correctedOn: string | null;
  /** Null when it cannot be known, for example because the date on the form was impossible. */
  daysToDisclose: number | null;
  amount: Range;
  comment: string | null;
  sourceUrl: string;
};

/** A trade reduced to what a chart needs. Full rows come from /v1/trades. */
export type TradePoint = { on: string; side: Side; min: number; max: number | null; days: number | null; label: string };

/** `late` counts trades first disclosed more than 45 days after they were made. */
export type Flow = { buys: number; sells: number; late: number; buyValue: Range; sellValue: Range };
export type TickerFlow = Flow & { ticker: string; name: string | null; members: number; lastTradedOn: string };
export type MonthFlow = { month: string; buys: number; sells: number; buyValue: Range; sellValue: Range };

export type Status = {
  /** When each chamber was last read successfully. A run can succeed for one and fail for the other. */
  sources: { chamber: Chamber; updatedAt: string | null }[];
  lastRun: { status: string; startedAt: string; failedStages: string[] } | null;
  coverage: { chamber: Chamber; kind: 'ptr' | 'annual'; filings: number; read: number; scanned: number; withdrawn: number; unread: number; newestFiling: string | null }[];
};

/** One trade report. `assets` names up to four of its largest trades. */
export type Report = { id: string; member: MemberRef; filedOn: string; sourceUrl: string; summary: Flow & { trades: number; longestDays: number | null }; assets: string[] };

/**
 * Trades by days until disclosed, and how they did against the S&P 500 (SPY)
 * over the 90 days after the trade. `compared` counts the trades with a price on
 * both days. A sale is ahead if the stock then did worse than the market.
 * `edge` is the median difference in percentage points.
 */
export type WaitGroup = { from: number | null; to: number | null; trades: number; compared: number; ahead: number; edge: number | null };
/** `groups` always has the same five waits. A sixth, with `from: null`, holds unknown waits. */
export type Waits = { total: WaitGroup; groups: WaitGroup[] };

export type Overview = {
  waits: Waits;
  totals: { trades: number; members: number; tickers: number; since: string; scannedReports: number };
  lastYear: { trades: number; members: number; late: number; lateMembers: number; medianDays: number | null };
  months: MonthFlow[];
  /**
   * Members in office with at least 20 trades in the past three years, by name.
   * `known` leaves out trades whose wait cannot be known. `lateReports` matters
   * because one late report can contain hundreds of trades.
   */
  lateShare: { member: MemberRef; known: number; late: number; lateReports: number; scannedReports: number }[];
  latest: Report[];
};

export type TradePage = { total: number; page: number; pageSize: number; trades: Trade[] };

export type MemberSummary = MemberRef & {
  trades: number;
  buys: number;
  sells: number;
  late: number;
  lastTradedOn: string | null;
  scannedReports: number;
  /** An estimate: the middle of each reported range, assets minus debts. */
  netWorth: { year: number; estimate: number } | null;
  /** As in `Waits.total`. `edge` is null below 20 different comparable trades on 10 days. */
  market: { compared: number; ahead: number; edge: number | null };
};

/**
 * `estimate` takes the middle of each reported range. `lowest` and `highest` are
 * the limits the forms allow. With `openEnded`, an item was reported only as
 * "over" an amount and counts at that amount, so the true figure may be higher.
 */
export type NetWorthYear = { year: number; estimate: { assets: number; debts: number; net: number }; lowest: number; highest: number; openEnded: boolean; filedOn: string | null; sourceUrl: string };

export type MemberDetail = {
  waits: Waits;
  member: MemberRef & { tookOffice: string; leftOffice: string | null };
  committees: { id: string; name: string; title: string | null }[];
  /** `chamberMedianDays` is the typical wait of all trades in the same chamber, for comparison. */
  summary: Flow & { trades: number; lateReports: number; medianDays: number | null; chamberMedianDays: number | null; firstTradedOn: string | null; lastTradedOn: string | null };
  tickers: TickerFlow[];
  /** `label` is the ticker, or the asset name when there is none. */
  points: TradePoint[];
  netWorth: NetWorthYear[];
  /** Years whose report lists no asset or debt with a value. */
  emptyYears: number[];
  scannedReports: { filedOn: string | null; kind: 'ptr' | 'annual'; sourceUrl: string }[];
};

/**
 * A trade in an industry that a committee oversaw while the member sat on it,
 * plus at least one more fact. It comes from public records and is not a
 * finding that anyone broke a rule.
 */
export type Overlap = {
  trade: Trade;
  /** In plain words, such as "defense contractors". */
  industry: string;
  committees: { id: string; name: string }[];
  /** This member's trades before the day of this one. */
  earlierTrades: number;
  /** late: public after more than 45 days. first: no earlier trade in any company listed for this industry. largest: a higher amount range than every earlier trade. */
  facts: ('late' | 'first' | 'largest')[];
};
export type Overlaps = {
  /** All of the member's trades in industries their committees oversaw, including those without another fact. */
  inOverseen: number;
  total: number;
  overlaps: Overlap[];
  /** For each committee and industry above: everyone who served since the lists began, and how many of them traded the industry while serving. */
  peers: { committee: string; industry: string; served: number; traded: number }[];
};
/** The curated lists behind the overlaps. `ruleText` quotes the chamber's own rules. */
export type Oversight = {
  since: string | null;
  industries: { label: string; companies: { ticker: string; name: string }[]; committees: { name: string; ruleText: string; sourceUrl: string }[] }[];
};

/** `trades`: how often this member traded the same ticker, in any year. `category` is "Type not stated" when the form did not say and it could not be worked out. */
export type Holding = { name: string; kind: 'asset' | 'liability'; category: string; owner: 'self' | 'spouse' | 'joint' | 'dependent'; ticker: string | null; value: Range; trades: number };
export type Holdings = { year: number; sourceUrl: string; filedOn: string | null; holdings: Holding[] };

export type Vote = { congress: number; chamber: Chamber; number: number; date: string; bill: string | null; question: string | null; description: string | null; result: string | null; yeas: number; nays: number; position: 'yea' | 'nay' | 'present' | 'absent' };
export type Votes = { total: number; missed: number; votes: Vote[] };

export type StockDetail = {
  ticker: string;
  name: string | null;
  summary: Flow & { trades: number; members: number; firstTradedOn: string; lastTradedOn: string };
  /** `committees` are current assignments only. They say nothing about when an older trade was made. */
  members: (Flow & { member: MemberRef; committees: string[]; lastTradedOn: string; points: TradePoint[] })[];
  prices: { dates: string[]; closes: number[]; refreshedAt: string } | null;
};

export type SearchResults = { members: MemberRef[]; stocks: { ticker: string; name: string | null; trades: number }[] };
export type ApiError = { error: { code: 'bad_request' | 'not_found' | 'unavailable' | 'internal'; message: string } };
