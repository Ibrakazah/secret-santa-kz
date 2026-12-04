import { useEffect } from 'react';

const BASE = 'Тайный Санта';

/** Заголовок вкладки браузера: «Страница — Тайный Санта». Без аргумента — просто название приложения. */
export function useTitle(page?: string | null) {
  useEffect(() => {
    document.title = page ? `${page} — ${BASE}` : BASE;
  }, [page]);
}
