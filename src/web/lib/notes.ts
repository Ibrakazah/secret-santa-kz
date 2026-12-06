import { useEffect } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { NotificationDTO } from '../../shared/api';
import { api } from './api';
import { useNotifications } from './hooks';

/** На какую вкладку группы ведёт ссылка уведомления: null — на группу вообще, undefined — не на эту группу. */
export function noteTab(link: string, groupId: string): string | null | undefined {
  const u = new URL(link, 'http://x');
  const m = u.pathname.match(/^\/g\/([^/]+)(?:\/([^/]+))?\/?$/);
  if (!m || m[1] !== groupId) return undefined;
  if (!m[2]) return null;
  if (m[2] === 'chat') return u.searchParams.get('side') === 'santa' ? 'santa' : 'give';
  return m[2];
}

/**
 * Помечает прочитанными непрочитанные уведомления, которые выбрал `pick`: человек уже видит то, о чём они сообщают.
 * `enabled` — экран действительно на виду (данные загружены, нужный блок смонтирован).
 */
export function useMarkNotesRead(enabled: boolean, pick: (n: NotificationDTO) => boolean, deps: unknown[]) {
  const qc = useQueryClient();
  const notes = useNotifications(enabled).data;
  useEffect(() => {
    if (!enabled || !notes) return;
    const ids = notes.items.filter((n) => !n.read && n.link && pick(n)).map((n) => n.id);
    if (!ids.length) return;
    api('/notifications/read', { body: { ids } })
      .then(() => qc.invalidateQueries({ queryKey: ['notifications'] }))
      .catch(() => {});
  }, [enabled, notes, ...deps]); // eslint-disable-line react-hooks/exhaustive-deps -- pick приходит новым замыканием, вместо него вызывающий передаёт deps
}
