// Клиент API: fetch с cookie-сессией, ошибки — ApiError с кодом и человеческим сообщением.
import type { ErrorCode } from '../../shared/api';

import { hasT, t } from '../i18n';
export type ClientErrorCode = ErrorCode | 'network' | 'unknown';

const messages = (): Record<ClientErrorCode, string> => ({
  unauthorized: t('Нужно войти в аккаунт'),
  not_found: t('Не нашли — возможно, ссылка устарела или группы уже нет'),
  forbidden: t('Это действие вам недоступно'),
  validation: t('Проверьте введённые данные'),
  draw_impossible: t('С такими исключениями жеребьёвка невозможна'),
  already_drawn: t('Жеребьёвка уже прошла — вступить нельзя'),
  too_few_members: t('Для жеребьёвки нужно минимум 3 участника'),
  rate_limited: t('Слишком часто, попробуйте через минуту'),
  conflict: t('Не получилось: состояние группы изменилось. Обновите страницу'),
  not_revealed: t('Раскрытие ещё не открыто'),
  internal: t('Что-то пошло не так на сервере. Попробуйте ещё раз'),
  network: t('Нет связи с сервером. Проверьте интернет и попробуйте ещё раз'),
  unknown: t('Что-то пошло не так. Попробуйте ещё раз'),
});

export class ApiError extends Error {
  code: ClientErrorCode;
  status: number;
  details?: unknown;
  constructor(code: ClientErrorCode, status: number, message?: string, details?: unknown) {
    super(message || messages()[code]);
    this.code = code;
    this.status = status;
    this.details = details;
  }
}

/** Человеческое сообщение; overrides позволяют уточнить текст под контекст. */
export function errMsg(e: unknown, overrides?: Partial<Record<ClientErrorCode, string>>): string {
  if (e instanceof ApiError) {
    return overrides?.[e.code] ?? e.message;
  }
  return messages().unknown;
}

const KNOWN = new Set<string>(Object.keys(messages()));

type Opts = { method?: string; body?: unknown; signal?: AbortSignal };

export async function api<T = void>(path: string, opts: Opts = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      method: opts.method ?? (opts.body !== undefined ? 'POST' : 'GET'),
      credentials: 'include',
      cache: 'no-store',
      headers: opts.body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
      signal: opts.signal,
    });
  } catch (e) {
    if ((e as Error)?.name === 'AbortError') throw e;
    throw new ApiError('network', 0);
  }
  if (res.status === 204) return undefined as T;
  let data: unknown = null;
  const text = await res.text();
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }
  }
  if (!res.ok) {
    const err = (data as { error?: { code?: string; message?: string; details?: unknown } } | null)?.error;
    let code: ClientErrorCode = err?.code && KNOWN.has(err.code) ? (err.code as ClientErrorCode) : 'unknown';
    if (!err?.code) {
      if (res.status === 401) code = 'unauthorized';
      else if (res.status === 404) code = 'not_found';
      else if (res.status === 403) code = 'forbidden';
      else if (res.status === 429) code = 'rate_limited';
    }
    // Для validation показываем сообщение сервера (русское, переводим по словарю; без перевода — общий текст), для остальных — наши тексты.
    const msg = code === 'validation' && err?.message && hasT(err.message) ? t(err.message) : messages()[code];
    throw new ApiError(code, res.status, msg, err?.details);
  }
  return data as T;
}
