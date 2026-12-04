import type { GroupStatus } from '../../shared/api';

const L: Record<GroupStatus, string> = {
  open: 'Набор участников',
  drawn: 'Жеребьёвка прошла',
  revealed: 'Раскрытие',
};

export function StatusChip({ status }: { status: GroupStatus }) {
  return <span className={`chip chip-${status}`}>{L[status]}</span>;
}
