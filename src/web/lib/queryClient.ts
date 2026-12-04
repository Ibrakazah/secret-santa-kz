import { QueryClient } from '@tanstack/react-query';
import { ApiError } from './api';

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
  },
});

/** Смена аккаунта: чистим весь кэш и перезагружаем приложение. */
export function resetSession(to = '/') {
  queryClient.clear();
  location.assign(to);
}

/** Только относительные пути внутри приложения. */
export function safeNext(next: string | null | undefined): string {
  if (!next || !next.startsWith('/') || next.startsWith('//') || next.includes('\\')) return '/';
  return next;
}
