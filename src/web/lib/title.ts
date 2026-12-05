import { useEffect } from 'react';

import { t } from '../i18n';
const BASE = t('Тайный Санта');

let current = BASE;
let unread = 0;
const apply = () => {
  document.title = unread > 0 ? `(${unread > 9 ? '9+' : unread}) ${current}` : current;
};

/** Заголовок вкладки браузера: «Страница — Тайный Санта». Без аргумента — просто название приложения. */
export function useTitle(page?: string | null) {
  useEffect(() => {
    current = page ? `${page} — ${BASE}` : BASE;
    apply();
  }, [page]);
}

/** Непрочитанные уведомления видны и на свёрнутой вкладке: «(2) Мой Санта — Тайный Санта». */
export function setTitleUnread(n: number) {
  if (n === unread) return;
  unread = n;
  apply();
}
