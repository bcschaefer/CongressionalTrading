import { addDays } from '../lib/values.ts';

export type Seat = { bioguideId: string; firsts: string[]; lasts: string[]; chamber: string; state: string; district: number | null; start: string; end: string };
type Filer = { chamber: string; filerFirst: string; filerLast: string; filerSeat: string | null; filedOn: string | null };

const NICKNAMES = [
  'william bill will billy', 'james jim jimmy', 'robert bob rob bobby', 'thomas tom tommy', 'edward ed eddie ted', 'joseph joe joey',
  'donald don', 'michael mike', 'john jack johnny', 'randolph randall randy', 'benjamin ben', 'daniel dan danny', 'charles chuck charlie',
  'richard dick rick rich', 'peter pete', 'anthony tony', 'gregory greg', 'steven stephen steve', 'kenneth ken', 'francis frank', 'david dave',
  'christopher chris', 'andrew andy drew', 'matthew matt', 'samuel sam', 'timothy tim', 'raymond ray', 'frederick fred', 'lawrence larry',
  'nicholas nick', 'phillip philip phil', 'mitchell mitch', 'gerald jerry gerry', 'jerrold jerry', 'katherine kathy kay kate katie', 'deborah debbie',
  'patricia pat patty', 'susan sue suzan', 'margaret maggie', 'elizabeth liz beth lizzie', 'jeffrey jeff', 'ronald ron', 'leonard len', 'vincent vince',
  'gilbert gil', 'alexander alex', 'harold hal', 'theodore ted', 'eugene gene', 'walter walt', 'cynthia cindy', 'abigail abby', 'rohit ro',
  'alfred al', 'albert al', 'angela angie', 'gabriel gabe', 'ileana illeana', 'luis lou', 'lucia lucy', 'lucas luke', 'nelida nellie', 'jacklyn jacky',
].map((group) => new Set(group.split(' ')));

const HONORIFICS = new Set(['hon', 'honorable', 'mr', 'mrs', 'ms', 'dr', 'jr', 'sr', 'ii', 'iii', 'iv', 'md', 'facs', 'the']);

export const nameTokens = (value: string): string[] =>
  value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/['’`.]/g, '').split(/[^a-z]+/).filter((token) => token && !HONORIFICS.has(token));

export function firstNamesAgree(a: string[], b: string[]): boolean {
  return a.some((x) => b.some((y) => x === y || (x.length > 2 && y.length > 2 && (x.startsWith(y) || y.startsWith(x))) || NICKNAMES.some((group) => group.has(x) && group.has(y))));
}

/** People whose reports carry a legal name that their public name does not suggest. */
const ALSO_KNOWN_AS: Record<string, { firsts?: string[]; lasts?: string[] }> = {
  C001098: { firsts: ['rafael'] }, // Ted Cruz
  E000071: { firsts: ['john', 'kevin'] }, // Jake Ellzey
  O000174: { firsts: ['thomas'] }, // Jon Ossoff
  R000597: { firsts: ['hugh', 'thompson'] }, // Tom Rice
  R000600: { lasts: ['amata'] }, // Aumua Amata Coleman Radewagen
  R000618: { firsts: ['john'] }, // Pete Ricketts
  T000464: { firsts: ['raymond'] }, // Jon Tester
  T000479: { firsts: ['nicholas'] }, // Van Taylor
};

/** True for the same word, or a long one with a single letter changed (Velasquez, Velázquez). */
const sameWord = (a: string, b: string) => a === b || (a.length > 5 && a.length === b.length && [...a].filter((letter, index) => letter !== b[index]).length === 1);

export type Match = { bioguideId: string; method: string };

/**
 * Finds the member of Congress who filed a report. First name, last name and,
 * in the House, state must all agree for someone in office at the time.
 *
 * Never loosen this to "same last name". Candidates file annual reports too,
 * and many share a surname with a member: that rule once gave Rodney Davis's
 * report to Danny Davis. A near miss is returned as a doubt for a person to
 * check, and the filing stays unmatched. A missing name goes in ALSO_KNOWN_AS.
 */
export function matchFiler(filer: Filer, seats: Seat[]): { match: Match | null; doubt: boolean } {
  if (!filer.filedOn) return { match: null, doubt: false };
  // Members file for a while after leaving, and members-elect just before joining.
  const from = addDays(filer.filedOn, -540);
  const to = addDays(filer.filedOn, 45);
  // The House writes American Samoa as AQ.
  const code = filer.filerSeat?.replace(/^AQ/, 'AS').match(/^([A-Z]{2})(\d{2})$/);
  const [state, district] = [code?.[1], Number(code?.[2])];
  const near = seats.filter((seat) => seat.chamber === filer.chamber && seat.start <= to && seat.end >= from && (!code || seat.state === state));
  // At-large districts appear as 00 in one source and 0 or 1 in the other.
  const sameSeat = (seat: Seat) => !!code && (seat.district === district || (district <= 1 && (seat.district ?? 0) <= 1));
  const firsts = nameTokens(filer.filerFirst);
  const lasts = nameTokens(filer.filerLast);

  const lastAgrees = (seat: Seat) => {
    const known = [...seat.lasts, ...(ALSO_KNOWN_AS[seat.bioguideId]?.lasts ?? [])];
    // Someone who files under a married name keeps the old one in the middle.
    const own = sameSeat(seat) ? [...lasts, ...firsts.slice(1)] : lasts;
    return own.some((token) => token.length > 1 && known.some((other) => sameWord(token, other)));
  };
  const firstAgrees = (seat: Seat) => firstNamesAgree(firsts, [...seat.firsts, ...(ALSO_KNOWN_AS[seat.bioguideId]?.firsts ?? [])]);
  const pick = (candidates: Seat[], method: string): Match | null => {
    const ids = new Set(candidates.map((seat) => seat.bioguideId));
    return ids.size === 1 ? { bioguideId: [...ids][0]!, method } : null;
  };

  const byLast = near.filter(lastAgrees);
  const byName = byLast.filter(firstAgrees);
  const match = pick(byName.filter(sameSeat), 'seat and name') ?? pick(byName, code ? 'state and name' : 'name');
  return { match, doubt: !match && (code ? byLast.some(sameSeat) : byLast.length > 0) };
}
