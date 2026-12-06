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

let resetting = false;
/** Идёт смена аккаунта: страница вот-вот перезагрузится по адресу из resetSession. */
export function isResettingSession() {
  return resetting;
}

/** Смена аккаунта: чистим весь кэш и перезагружаем приложение. */
export function resetSession(to = '/') {
  // Экран входа после очистки кэша заново узнаёт «я вошёл» и уводит на свой адрес;
  // этот переход в истории отменял location.assign — «Попробовать за минуту» оставалась без пробной группы.
  resetting = true;
  queryClient.clear();
  // черновики чатов принадлежат прежнему аккаунту — следующему они не достаются
  clearDrafts();
  // отметки «коробка распакована» тоже прежнего аккаунта
  clearUnwrapped();
  location.assign(to);
}

/** Только относительные пути внутри приложения. */
/** После входа по приглашению сразу вступаем: человек уже нажал «Войти и вступить», второе «Вступить» — лишнее касание. */
export const AUTO_JOIN_PARAM = 'join';
/** Главная с этим параметром сама собирает пробную группу: «Попробовать за минуту» прямо с экрана входа. */
export const TRY_PARAM = 'try';
export const TRY_PATH = `/?${TRY_PARAM}=1`;
export function afterAuth(next: string, store: Storage | null = tabStore()): string {
  if (!/^\/j\/[^/?#]+$/.test(next)) return next;
  markIntent(next, store);
  return `${next}?${AUTO_JOIN_PARAM}=1`;
}

/**
 * `?join=1` и `?try=1` в чужой ссылке не должны действовать сами.
 * Иначе ссылка `/j/КОД?join=1` молча вступала бы в чужую группу от имени вошедшего (имя и аватар видны организатору),
 * а `/?try=1` создавала бы пробную группу без нажатия. Метку ставит только наш экран входа, в этой вкладке и на один раз.
 */
const INTENT_KEY = 'santa:intent';
function tabStore(): Storage | null {
  try {
    return typeof sessionStorage === 'undefined' ? null : sessionStorage;
  } catch {
    return null;
  }
}
export function markIntent(path: string, store: Storage | null = tabStore()) {
  try {
    store?.setItem(INTENT_KEY, path);
  } catch {
    /* приватный режим без хранилища: автодействие просто не сработает, кнопка останется */
  }
}
export function takeIntent(path: string, store: Storage | null = tabStore()): boolean {
  try {
    if (store?.getItem(INTENT_KEY) !== path) return false;
    store.removeItem(INTENT_KEY);
    return true;
  } catch {
    return false;
  }
}

export function safeNext(next: string | null | undefined): string {
  if (!next || !next.startsWith('/') || next.startsWith('//') || next.includes('\\')) return '/';
  return next;
}
