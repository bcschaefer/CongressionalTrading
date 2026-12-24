import { parse } from 'csv-parse/sync';
import { request } from '../lib/http.ts';

// Voteview (UCLA) publishes one complete file per chamber and Congress.
const BASE = 'https://voteview.com/static/data/out';

export type Rollcall = { number: number; held_on: string; bill: string | null; question: string | null; description: string | null; result: string | null; yeas: number; nays: number };

const csv = async (path: string) =>
  parse(await (await request(`${BASE}/${path}`, { timeoutMs: 120_000 })).text(), { columns: true, skip_empty_lines: true, relax_quotes: true }) as Record<string, string>[];

const letter = (code: number) => (code >= 1 && code <= 3 ? 'Y' : code >= 4 && code <= 6 ? 'N' : code === 7 || code === 8 ? 'P' : code === 9 ? 'A' : '-');

/** The Congress in session on a date. A new one starts on January 3 of odd years. */
export function congressOn(date: Date): number {
  const beforeSwearingIn = date.getUTCMonth() === 0 && date.getUTCDate() < 3;
  return Math.floor(((beforeSwearingIn ? date.getUTCFullYear() - 1 : date.getUTCFullYear()) - 1789) / 2) + 1;
}

export async function loadVotes(congress: number, chamber: 'house' | 'senate') {
  const prefix = `${chamber === 'house' ? 'H' : 'S'}${congress}`;
  const [rollcalls, votes, members] = await Promise.all([
    csv(`rollcalls/${prefix}_rollcalls.csv`),
    csv(`votes/${prefix}_votes.csv`),
    csv(`members/${prefix}_members.csv`),
  ]);
  const text = (value?: string) => value?.trim() || null;
  const list: Rollcall[] = rollcalls.map((row) => ({
    number: Number(row.rollnumber),
    held_on: row.date!,
    bill: text(row.bill_number),
    question: text(row.vote_question),
    description: text(row.vote_desc) ?? text(row.dtl_desc),
    result: text(row.vote_result),
    yeas: Number(row.yea_count),
    nays: Number(row.nay_count),
  }));
  const length = Math.max(0, ...list.map((row) => row.number));
  const bioguide = new Map(members.filter((row) => row.bioguide_id).map((row) => [String(Number(row.icpsr)), row.bioguide_id!]));
  const positions = new Map<string, string[]>();
  for (const vote of votes) {
    const id = bioguide.get(String(Number(vote.icpsr)));
    if (!id) continue;
    let row = positions.get(id);
    if (!row) positions.set(id, (row = Array<string>(length).fill('-')));
    row[Number(vote.rollnumber) - 1] = letter(Number(vote.cast_code));
  }
  return { rollcalls: list, positions: [...positions].map(([bioguide_id, row]) => ({ bioguide_id, positions: row.join('') })) };
}
