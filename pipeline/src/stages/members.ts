import type { Database } from '@ct/database';
import { loadCongress, type Legislator, type Term } from '../sources/congress.ts';
import { nameTokens, type Seat } from './match.ts';

const SERVED_SINCE = '2011-01-01'; // the STOCK Act disclosures start in 2012

const party = (value?: string) =>
  !value ? null : /^dem/i.test(value) ? 'D' : /^rep/i.test(value) ? 'R' : /^ind/i.test(value) ? 'I' : value;
const chamber = (term: Term) => (term.type === 'sen' ? 'senate' : 'house');

function toMember({ person, inOffice }: { person: Legislator; inOffice: boolean }) {
  const { name, terms } = person;
  const last = terms.at(-1)!;
  return {
    bioguide_id: person.id.bioguide,
    first_name: name.first,
    last_name: name.last,
    full_name: name.official_full ?? [name.first, name.middle, name.last, name.suffix].filter(Boolean).join(' '),
    nickname: name.nickname ?? null,
    party: party(last.party),
    chamber: chamber(last),
    state: last.state,
    district: last.district ?? null,
    in_office: inOffice,
    first_took_office: terms[0]!.start,
    left_office: inOffice ? null : last.end,
  };
}

export async function syncMembers(db: Database) {
  const { legislators, committees, assignments } = await loadCongress(SERVED_SINCE);
  const members = legislators.map(toMember);
  const terms = legislators.flatMap(({ person }) =>
    person.terms.map((term) => ({
      bioguide_id: person.id.bioguide, start_date: term.start, end_date: term.end, chamber: chamber(term),
      state: term.state, district: term.district ?? null, party: party(term.party),
    }))
  );
  const known = new Set(members.map((member) => member.bioguide_id));
  const committeeRows = committees.map((row) => ({ committee_id: row.thomas_id, name: row.name, chamber: row.type, url: row.url ?? null }));
  const seats = committeeRows.flatMap(({ committee_id }) =>
    (assignments[committee_id] ?? []).filter((row) => known.has(row.bioguide)).map((row) => ({ committee_id, bioguide_id: row.bioguide, title: row.title ?? null, rank: row.rank ?? null }))
  );

  await db.transaction(async (query) => {
    await query(
      `insert into congress.members select * from jsonb_populate_recordset(null::congress.members, $1)
       on conflict (bioguide_id) do update set
         first_name = excluded.first_name, last_name = excluded.last_name, full_name = excluded.full_name, nickname = excluded.nickname,
         party = excluded.party, chamber = excluded.chamber, state = excluded.state, district = excluded.district,
         in_office = excluded.in_office, first_took_office = excluded.first_took_office, left_office = excluded.left_office
       where (members.*) is distinct from (excluded.*)`,
      [JSON.stringify(members)]
    );
    await query('delete from congress.member_terms');
    await query(
      `insert into congress.member_terms select * from jsonb_populate_recordset(null::congress.member_terms, $1)
       on conflict do nothing`,
      [JSON.stringify(terms)]
    );
    await query('delete from congress.committee_members');
    await query('delete from congress.committees');
    await query('insert into congress.committees select * from jsonb_populate_recordset(null::congress.committees, $1)', [JSON.stringify(committeeRows)]);
    await query(
      'insert into congress.committee_members select * from jsonb_populate_recordset(null::congress.committee_members, $1) on conflict do nothing',
      [JSON.stringify(seats)]
    );
  });

  // Alternate spellings help matching (married names, accents, legal first names).
  const matchable: Seat[] = legislators.flatMap(({ person }) => {
    const { name, other_names: others = [] } = person;
    const firsts = nameTokens([name.first, name.middle, name.nickname, name.official_full?.split(' ')[0], ...others.map((other) => other.first)].filter(Boolean).join(' '));
    const lasts = nameTokens([name.last, ...others.map((other) => other.last)].filter(Boolean).join(' '));
    return person.terms.map((term) => ({
      bioguideId: person.id.bioguide, firsts, lasts, chamber: chamber(term), state: term.state, district: term.district ?? null, start: term.start, end: term.end,
    }));
  });
  return { seats: matchable, members: members.length, in_office: members.filter((member) => member.in_office).length, committees: committeeRows.length };
}
