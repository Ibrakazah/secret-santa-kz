import type { GroupStatus } from '../../shared/api';

import { t } from '../i18n';
const L: Record<GroupStatus, string> = {
  open: t('Набор участников'),
  drawn: t('Жеребьёвка прошла'),
  revealed: t('Раскрытие'),
};

export function StatusChip({ status }: { status: GroupStatus }) {
  return <span className={`chip chip-${status}`}>{L[status]}</span>;
}
