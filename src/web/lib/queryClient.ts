import { QueryClient } from '@tanstack/react-query';
import { ApiError } from './api';
import { clearDrafts } from './drafts';
import { clearUnwrapped } from './unwrap';

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 4000,
      refetchOnWindowFocus: true,
      retry: (count, err) => {
        if (err instanceof ApiError && [401, 403, 404, 409, 429].includes(err.status)) return false;
        return count < 1;
      },
    },
    // Мутации не «замораживаем» без сети: пользователь сразу видит тост «Нет связи»,
    // а не вечную крутилку и внезапную отправку через минуту, когда он уже ушёл с экрана.
    mutations: { networkMode: 'always', retry: false },
  },
});

/** Смена аккаунта: чистим весь кэш и перезагружаем приложение. */
export function resetSession(to = '/') {
  queryClient.clear();
  // черновики чатов принадлежат прежнему аккаунту — следующему они не достаются
  clearDrafts();
  // отметки «коробка распакована» тоже прежнего аккаунта
  clearUnwrapped();
  location.assign(to);
}

/** Только относительные пути внутри приложения. */
export function safeNext(next: string | null | undefined): string {
  if (!next || !next.startsWith('/') || next.startsWith('//') || next.includes('\\')) return '/';
  return next;
}
