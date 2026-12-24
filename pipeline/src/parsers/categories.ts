/** Groups the two chambers' very different asset types into one small set. */
export const CATEGORIES = ['Stocks', 'Funds', 'Bonds', 'Real estate', 'Business', 'Cash', 'Retirement', 'Insurance', 'Crypto', 'Other'] as const;
export type Category = (typeof CATEGORIES)[number];

// https://fd.house.gov/reference/asset-type-codes.aspx
const HOUSE_CODES: Record<string, Category> = {
  ST: 'Stocks', RS: 'Stocks', SA: 'Stocks', PS: 'Stocks', OP: 'Stocks', FU: 'Other',
  MF: 'Funds', EF: 'Funds', ET: 'Funds', RE: 'Funds', HE: 'Funds', HN: 'Funds', EQ: 'Funds',
  '5C': 'Funds', '5F': 'Funds', '5P': 'Funds',
  GS: 'Bonds', CS: 'Bonds', AB: 'Bonds', DO: 'Business',
  RP: 'Real estate', FA: 'Real estate', MO: 'Real estate',
  BA: 'Cash', CU: 'Cash', IH: 'Retirement', '4K': 'Retirement', IR: 'Retirement', PE: 'Retirement', DB: 'Retirement',
  DC: 'Retirement', FN: 'Insurance', VA: 'Insurance', VI: 'Insurance', WU: 'Insurance', CT: 'Crypto', OL: 'Business', FE: 'Other', OT: 'Other',
};

const SENATE_RULES: [RegExp, Category][] = [
  [/crypto/i, 'Crypto'],
  [/real estate/i, 'Real estate'],
  [/mutual fund|exchange traded|\betf\b|investment fund|529|education savings|common trust/i, 'Funds'],
  [/bond|treasur|government securit|note\b|municipal/i, 'Bonds'],
  [/bank deposit|cash|checking|savings account|money market/i, 'Cash'],
  [/retirement|\bira\b|401|pension|deferred compensation|defined (benefit|contribution)/i, 'Retirement'],
  [/annuit|insurance/i, 'Insurance'],
  [/stock|option|securit/i, 'Stocks'],
  [/business|company|partnership|farm|intellectual|receivable/i, 'Business'],
];

export const houseCategory = (code: string | null): Category => (code && HOUSE_CODES[code]) || 'Other';
export const senateCategory = (type: string): Category => SENATE_RULES.find(([pattern]) => pattern.test(type))?.[1] ?? 'Other';
