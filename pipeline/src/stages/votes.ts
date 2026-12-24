import type { Database } from '@ct/database';
import { loadVotes } from '../sources/votes.ts';

export async function syncVotes(db: Database, congresses: number[]) {
  const stats = { rollcalls: 0, members: 0 };
  for (const congress of congresses) {
    for (const chamber of ['house', 'senate'] as const) {
      const { rollcalls, positions } = await loadVotes(congress, chamber);
      await db.transaction(async (query) => {
        await query(
          `insert into congress.rollcalls (congress, chamber, number, held_on, bill, question, description, result, yeas, nays)
           select $2, $3, number, held_on, bill, question, description, result, yeas, nays from jsonb_populate_recordset(null::congress.rollcalls, $1)
           on conflict (congress, chamber, number) do nothing`,
          [JSON.stringify(rollcalls), congress, chamber]
        );
        await query(
          `insert into congress.member_votes (bioguide_id, congress, chamber, positions)
           select r.bioguide_id, $2, $3, r.positions from jsonb_populate_recordset(null::congress.member_votes, $1) r join congress.members m using (bioguide_id)
           on conflict (bioguide_id, congress, chamber) do update set positions = excluded.positions where member_votes.positions <> excluded.positions`,
          [JSON.stringify(positions), congress, chamber]
        );
      });
      stats.rollcalls += rollcalls.length;
      stats.members += positions.length;
    }
  }
  return stats;
}
