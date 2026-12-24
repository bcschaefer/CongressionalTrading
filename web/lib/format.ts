import type { MemberRef, MonthFlow, Range, Status, TradePoint } from '@ct/api/contract';

const day = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
const month = new Intl.DateTimeFormat('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });

export const formatDate = (value: string) => day.format(new Date(value));
export const formatMonth = (value: string) => month.format(new Date(value));
export const count = (value: number) => value.toLocaleString('en-US');
export const plural = (value: number, one: string, many = `${one}s`) => `${count(value)} ${value === 1 ? one : many}`;

/** $950, $15K, $1.2M, $3.4B. */
export function money(value: number): string {
  const sign = value < 0 ? '−' : '';
  const size = Math.abs(value);
  for (const [limit, suffix] of [[1e9, 'B'], [1e6, 'M'], [1e3, 'K']] as const) {
    // 999,999 must read $1M, not $1000K.
    if (size >= limit * 0.9995) {
      const scaled = size / limit;
      return `${sign}$${scaled.toFixed(scaled < 9.95 ? 1 : 0).replace(/\.0$/, '')}${suffix}`;
    }
  }
  return `${sign}$${Math.round(size).toLocaleString('en-US')}`;
}

/** A difference in percentage points: "+2.1 points". */
export const points = (edge: number) => `${edge > 0 ? '+' : edge < 0 ? '−' : ''}${Math.abs(edge).toFixed(1)} points`;

/** Forms ask for a bracket, so amounts stay brackets: "$1K–$15K", "over $1M". */
export function formatRange({ min, max }: Range): string {
  if (max === null) return min > 0 ? `over ${money(min)}` : 'not limited';
  const [low, high] = [money(min), money(max)];
  return low === high ? low : `${low} to ${high}`;
}

const PARTY: Record<string, string> = { D: 'Democrat', R: 'Republican', I: 'Independent' };
export const partyName = (party: string | null) => (party ? (PARTY[party] ?? party) : 'No party listed');
const STATES: Record<string, string> = Object.fromEntries(
  'AL Alabama,AK Alaska,AZ Arizona,AR Arkansas,CA California,CO Colorado,CT Connecticut,DE Delaware,FL Florida,GA Georgia,HI Hawaii,ID Idaho,IL Illinois,IN Indiana,IA Iowa,KS Kansas,KY Kentucky,LA Louisiana,ME Maine,MD Maryland,MA Massachusetts,MI Michigan,MN Minnesota,MS Mississippi,MO Missouri,MT Montana,NE Nebraska,NV Nevada,NH New Hampshire,NJ New Jersey,NM New Mexico,NY New York,NC North Carolina,ND North Dakota,OH Ohio,OK Oklahoma,OR Oregon,PA Pennsylvania,RI Rhode Island,SC South Carolina,SD South Dakota,TN Tennessee,TX Texas,UT Utah,VT Vermont,VA Virginia,WA Washington,WV West Virginia,WI Wisconsin,WY Wyoming,DC District of Columbia,PR Puerto Rico,GU Guam,VI U.S. Virgin Islands,AS American Samoa,MP Northern Mariana Islands'
    .split(',').map((entry) => [entry.slice(0, 2), entry.slice(3)])
);
const plurals = new Intl.PluralRules('en-US', { type: 'ordinal' });
export const ordinal = (value: number) => `${value}${{ one: 'st', two: 'nd', few: 'rd', other: 'th', zero: 'th', many: 'th' }[plurals.select(value)]}`;
/** "CA-11" or "WY at large" for the House, "Senator for New York" for the Senate. */
export function office({ state, district, chamber, inOffice }: Pick<MemberRef, 'state' | 'district' | 'chamber' | 'inOffice'>): string {
  if (chamber === 'house') return district ? `${state}-${district}` : `${state} at large`;
  return `${inOffice ? 'Senator' : 'Former senator'} for ${STATES[state] ?? state}`;
}
export const seat = (member: Pick<MemberRef, 'party' | 'state' | 'district' | 'chamber'>) =>
  `${member.party ?? '?'}-${member.state}${member.chamber === 'house' && member.district ? `-${member.district}` : ''}`;

/**
 * What to tell visitors when a chamber has not been read for three days. The age
 * is worked out here, on every request, because cached answers do not grow old.
 */
export function staleNotice(sources: Status['sources'], now: Date): string | null {
  const old = sources.filter((source) => !source.updatedAt || now.getTime() - Date.parse(source.updatedAt) > 3 * 86_400_000);
  if (!old.length) return null;
  const say = ({ chamber, updatedAt }: Status['sources'][number]) =>
    `${chamber === 'house' ? 'House' : 'Senate'} reports ${updatedAt ? `were last updated on ${formatDate(updatedAt)}` : 'have not been loaded'}`;
  return `${old.map(say).join(', and ')}.${old.some((source) => source.updatedAt) ? ' Newer trades are missing.' : ''}`;
}

/** The middle of a range. "Over $1M" has no middle, so it counts as $1M. */
export const middle = ({ min, max }: Range) => (min + (max ?? min)) / 2;

/** Adds two ranges. One open-ended amount makes the sum open-ended. */
export const addRange = (a: Range, b: Range): Range => ({ min: a.min + b.min, max: a.max === null || b.max === null ? null : a.max + b.max });
/** The same day some months earlier, or the last day of that month: May 31 minus three months is February 28. */
export function monthsBefore(day: string, months: number): string {
  const [year, month, date] = day.split('-').map(Number) as [number, number, number];
  const last = new Date(Date.UTC(year, month - months, 0)).getUTCDate();
  return new Date(Date.UTC(year, month - 1 - months, Math.min(date, last))).toISOString().slice(0, 10);
}
export const daysBefore = (day: string, days: number) => new Date(Date.parse(day) - days * 86_400_000).toISOString().slice(0, 10);

/** Adds trades up by month, or by day, for the activity charts. `month` is the first day of the period. */
export function toMonths(points: TradePoint[], period: 'month' | 'day' = 'month'): MonthFlow[] {
  const months = new Map<string, MonthFlow>();
  for (const { on, side, min, max } of points) {
    if (side === 'exchange') continue;
    const month = period === 'day' ? on.slice(0, 10) : `${on.slice(0, 7)}-01`;
    const entry = months.get(month) ?? { month, buys: 0, sells: 0, buyValue: { min: 0, max: 0 }, sellValue: { min: 0, max: 0 } };
    if (side === 'buy') months.set(month, { ...entry, buys: entry.buys + 1, buyValue: addRange(entry.buyValue, { min, max }) });
    else months.set(month, { ...entry, sells: entry.sells + 1, sellValue: addRange(entry.sellValue, { min, max }) });
  }
  return [...months.values()].sort((a, b) => a.month.localeCompare(b.month));
}

