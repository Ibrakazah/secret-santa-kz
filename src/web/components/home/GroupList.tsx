import type { GroupSummary } from '../../../shared/api';
import { GroupCard } from './GroupCard';

const ORDER = { open: 0, drawn: 1, revealed: 2 } as const;

/** open → drawn (ближайшее вручение первым) → revealed. */
export function sortGroups(groups: GroupSummary[]): GroupSummary[] {
  return [...groups].sort(
    (a, b) => ORDER[a.status] - ORDER[b.status] || a.exchangeDate.localeCompare(b.exchangeDate),
  );
}

export function GroupList({ groups }: { groups: GroupSummary[] }) {
  return (
    <div className="hm-list">
      {sortGroups(groups).map((g, i) => (
        <GroupCard key={g.id} group={g} index={i} />
      ))}
    </div>
  );
}
