import type { Holding, Range } from '@ct/api/contract';
import { addRange, formatRange, plural } from '@/lib/format';

/** This helps a reader see what a member owns while making laws that may affect it. */
export function HoldingsByKind({ holdings }: { holdings: Holding[] }) {
  const kinds = new Map<string, { value: Range; items: number; debt: boolean }>();
  for (const item of holdings) {
    const name = item.kind === 'liability' ? 'Debts' : item.category;
    const entry = kinds.get(name) ?? { value: { min: 0, max: 0 }, items: 0, debt: item.kind === 'liability' };
    kinds.set(name, { ...entry, value: addRange(entry.value, item.value), items: entry.items + 1 });
  }
  const rows = [...kinds].sort(([, a], [, b]) => Number(a.debt) - Number(b.debt) || (b.value.max ?? b.value.min) - (a.value.max ?? a.value.min));
  const largest = Math.max(1, ...rows.map(([, row]) => row.value.max ?? row.value.min));
  return (
    <ul className="ranges">
      {rows.map(([name, row]) => {
        const high = row.value.max ?? row.value.min;
        return (
          <li key={name}>
            <span className="who">{name} <small>{plural(row.items, 'item')}</small></span>
            <span className="track" aria-hidden="true"><i style={{ left: `${(row.value.min / largest) * 100}%`, width: `max(3px, ${((high - row.value.min) / largest) * 100}%)` }} /></span>
            <span className="what">{formatRange(row.value)}</span>
          </li>
        );
      })}
    </ul>
  );
}
