/** Groups the two chambers' very different asset types into one small set. */
export const CATEGORIES = ['Stocks', 'Options', 'Funds', 'Bonds', 'Real estate', 'Business', 'Cash', 'Retirement', 'Insurance', 'Crypto', 'Other'] as const;
export type Category = (typeof CATEGORIES)[number];

// https://fd.house.gov/reference/asset-type-codes.aspx
const HOUSE_CODES: Record<string, Category> = {
  ST: 'Stocks', RS: 'Stocks', SA: 'Stocks', PS: 'Business', OP: 'Options', FU: 'Other',
  MF: 'Funds', EF: 'Funds', ET: 'Funds', RE: 'Funds', HE: 'Funds', HN: 'Funds', EQ: 'Funds',
  '5C': 'Funds', '5F': 'Funds', '5P': 'Funds',
  GS: 'Bonds', CS: 'Bonds', AB: 'Bonds', DO: 'Business',
  RP: 'Real estate', FA: 'Real estate', MO: 'Real estate',
  BA: 'Cash', CU: 'Cash', IH: 'Retirement', '4K': 'Retirement', IR: 'Retirement', PE: 'Retirement', DB: 'Retirement',
  DC: 'Retirement', FN: 'Insurance', VA: 'Insurance', VI: 'Insurance', WU: 'Insurance', CT: 'Crypto', OL: 'Business', FE: 'Other', OT: 'Other',
};

const SENATE_RULES: [RegExp, Category][] = [
  [/crypto/i, 'Crypto'],
  [/\boption/i, 'Options'],
  [/real estate/i, 'Real estate'],
  [/mutual fund|exchange traded|\betf\b|investment fund|529|education savings|common trust/i, 'Funds'],
  [/bond|treasur|government securit|note\b|municipal/i, 'Bonds'],
  [/bank deposit|cash|checking|savings account|money market/i, 'Cash'],
  [/retirement|\bira\b|401|pension|deferred compensation|defined (benefit|contribution)/i, 'Retirement'],
  [/annuit|insurance/i, 'Insurance'],
  [/stock|securit|depository receipt/i, 'Stocks'],
  [/business|company|partnership|farm|intellectual|receivable/i, 'Business'],
];

export const houseCategory = (code: string | null): Category => (code && HOUSE_CODES[code]) || 'Other';
const CORPORATE_RULES: [RegExp, Category][] = [[/non-?public/i, 'Business'], [/option/i, 'Options'], [/bond|note/i, 'Bonds'], [/stock/i, 'Stocks']];
const firstMatch = (rules: [RegExp, Category][], text: string) => rules.find(([pattern]) => pattern.test(text))?.[1];
export const senateCategory = (type: string, detail = ''): Category =>
  (type === 'Corporate Securities' ? firstMatch(CORPORATE_RULES, detail) : undefined) ?? firstMatch(SENATE_RULES, type) ?? 'Other';

const NOT_A_SYMBOL = /^(IRA|SEP|JT|DC|SP|LLC|LP|ETF|ADR|INC|CD|TOD|USA|NY|CA|TX|FL|NEW|REIT|MMA|TSP)$/;

/**
 * Reports for 2013 to 2017 often have no type code. A ticker at the end of the
 * name, as in "Coca-Cola Company (KO)", means a stock or a fund. That was right
 * for 94% of the items whose type is known. Other wording was not reliable
 * enough, so the rest is left for the asset_types stage.
 */
export function fromName(name: string): { category: Category; symbol: string | null } {
  const symbol = /\(([A-Z][A-Z.]{0,5})\)\s*$/.exec(name)?.[1];
  if (!symbol || NOT_A_SYMBOL.test(symbol)) return { category: 'Other', symbol: null };
  // Mutual funds have five letters ending in X: VFINX.
  const fund = /^[A-Z]{4}X$/.test(symbol) || /\b(etfs?|funds?|fds?|index|ishares|spdr|powershares|proshares|vanguard)\b/i.test(name);
  return { category: fund ? 'Funds' : 'Stocks', symbol };
}
