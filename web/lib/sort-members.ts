import type { MemberSummary } from '@ct/api/contract';

/** `order` names what comes first, normally and reversed. Nothing to compare is always last. */
export const SORTS = {
  trades: { label: 'Number of trades', order: ['most', 'fewest'], of: (member: MemberSummary) => member.trades || null },
  recent: { label: 'Latest trade', order: ['newest', 'oldest'], of: (member: MemberSummary) => member.lastTradedOn },
  late: { label: 'Disclosed late', order: ['most', 'fewest'], of: (member: MemberSummary) => (member.trades ? member.late : null) },
  market: { label: 'Performance against the market', order: ['best', 'worst'], of: (member: MemberSummary) => member.market.edge },
  worth: { label: 'Net worth', order: ['highest', 'lowest'], of: (member: MemberSummary) => member.netWorth?.estimate ?? null },
  name: { label: 'Name', order: ['A', 'Z'], of: () => 0 },
} satisfies Record<string, { label: string; order: [string, string]; of: (member: MemberSummary) => number | string | null }>;
export type SortKey = keyof typeof SORTS;

/** Members arrive in order of last name, which also settles ties. */
export function sortMembers(members: MemberSummary[], key: SortKey, reversed: boolean): MemberSummary[] {
  if (key === 'name') return reversed ? members.toReversed() : members;
  return members.toSorted((a, b) => {
    const [first, second] = [SORTS[key].of(a), SORTS[key].of(b)];
    if (first === second) return 0;
    if (first === null) return 1;
    if (second === null) return -1;
    return first > second === reversed ? 1 : -1;
  });
}
