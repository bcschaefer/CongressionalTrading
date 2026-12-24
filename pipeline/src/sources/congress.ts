import { request } from '../lib/http.ts';

// Public-domain dataset maintained by GovTrack, ProPublica and others.
const BASE = 'https://unitedstates.github.io/congress-legislators';

export type Term = { type: 'rep' | 'sen'; start: string; end: string; state: string; district?: number; party?: string };
export type Legislator = {
  id: { bioguide: string };
  name: { first: string; last: string; middle?: string; suffix?: string; nickname?: string; official_full?: string };
  other_names?: { last?: string; first?: string }[];
  terms: Term[];
};
export type Committee = { type: 'house' | 'senate' | 'joint'; name: string; thomas_id: string; url?: string };
export type CommitteeMember = { bioguide: string; title?: string; rank?: number };

const load = async <T>(file: string) => (await request(`${BASE}/${file}.json`, { timeoutMs: 60_000 })).json() as Promise<T>;

export async function loadCongress(servedSince: string) {
  const [current, historical, committees, assignments] = await Promise.all([
    load<Legislator[]>('legislators-current'),
    load<Legislator[]>('legislators-historical'),
    load<Committee[]>('committees-current'),
    load<Record<string, CommitteeMember[]>>('committee-membership-current'),
  ]);
  if (current.length < 500) throw new Error(`Expected about 535 current legislators, got ${current.length}`);
  return {
    legislators: [
      ...current.map((person) => ({ person, inOffice: true })),
      ...historical
        .filter((person) => person.id.bioguide && person.terms.some((term) => term.end >= servedSince))
        .map((person) => ({ person, inOffice: false })),
    ],
    committees,
    assignments,
  };
}
