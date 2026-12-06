// Клиент API: fetch с cookie-сессией, ошибки — ApiError с кодом и человеческим сообщением.
import type { ErrorCode } from '../../shared/api';

import { hasT, lang, t } from '../i18n';
export type ClientErrorCode = ErrorCode | 'network' | 'unknown';

const messages = (): Record<ClientErrorCode, string> => ({
  unauthorized: t('Нужно войти в аккаунт'),
  not_found: t('Не нашли — возможно, ссылка устарела или группы уже нет'),
  forbidden: t('Это действие вам недоступно'),
  validation: t('Проверьте введённые данные'),
  draw_impossible: t('С такими исключениями жеребьёвка невозможна'),
  already_drawn: t('Жеребьёвка уже прошла — обновите страницу'),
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

// Сервер просыпается (холодный старт не достучался до базы): запрос до приложения не дошёл —
// его безопасно повторить, даже POST. Отличаем по заголовку, который ставит только api/index.ts.
export const BOOT_HEADER = 'x-santa-booting';
const BOOT_RETRIES = [700, 1500];
/** Дольше ждать нет смысла: функция Vercel сама обрывается через 10–30 с. ИИ-запросы укладываются в 10 с. */
export const REQUEST_TIMEOUT_MS = 25_000;
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function api<T = void>(path: string, opts: Opts = {}): Promise<T> {
  let res: Response;
  for (let attempt = 0; ; attempt++) {
    // Зависший запрос не должен навсегда оставлять спиннер и выключенную кнопку: через REQUEST_TIMEOUT_MS — «нет связи».
    // AbortSignal.any есть не во всех браузерах, поэтому свой контроллер.
    const ctl = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      ctl.abort();
    }, REQUEST_TIMEOUT_MS);
    const outer = opts.signal;
    const onOuter = () => ctl.abort();
    if (outer?.aborted) ctl.abort();
    else outer?.addEventListener('abort', onOuter, { once: true });
    try {
      res = await fetch(`/api${path}`, {
        method: opts.method ?? (opts.body !== undefined ? 'POST' : 'GET'),
        credentials: 'include',
        cache: 'no-store',
        headers: opts.body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
        body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
        signal: ctl.signal,
      });
    } catch (e) {
      if ((e as Error)?.name === 'AbortError' && !timedOut) throw e;
      throw new ApiError('network', 0);
    } finally {
      clearTimeout(timer);
      outer?.removeEventListener('abort', onOuter);
    }
    if (res.status !== 503 || !res.headers.get(BOOT_HEADER) || attempt >= BOOT_RETRIES.length) break;
    await pause(BOOT_RETRIES[attempt]);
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
    const msg = (code === 'validation' && err?.message && serverText(err.message)) || messages()[code];
    throw new ApiError(code, res.status, msg, err?.details);
  }
  return (lang() === 'ru' ? data : localizeNames(data)) as T;
}

/** Русский текст ошибки с сервера → на языке интерфейса; без перевода — undefined (покажем общий текст).
 *  Сообщения с числом («В вишлисте не больше 50 позиций») ищутся в словаре как шаблон с {n}. */
export function serverText(ru: string): string | undefined {
  if (hasT(ru)) return t(ru);
  const nums = ru.match(/\d+/g);
  if (nums?.length !== 1) return undefined;
  const key = ru.replace(/\d+/, '{n}');
  return hasT(key) ? t(key, { n: nums[0] }) : undefined;
}

// Подписи, которые сервер ставит вместо имени ушедшего участника, — на языке интерфейса (ADR-40).
// Меняем только точные значения полей *name: имена людей не трогаем.
const SERVER_NAMES = new Set(['Удалённый участник', 'Удалённый пользователь', 'Участник вышел']);
// имена ботов по умолчанию (server/bots/store.ts BOT_NAMES): «Бот Айгерим» → «Bot Айгерим»
const BOT_NAME = /^Бот (Айгерим|Нурлан|Сауле|Арман|Динара|Ермек|Мадина|Тимур|Асель|Данияр)$/;
// в английском интерфейсе имя бота латиницей: «Бот Данияр» → «Bot Daniyar» (на kk кириллица уместна)
const BOT_LATIN: Record<string, string> = { Айгерим: 'Aigerim', Нурлан: 'Nurlan', Сауле: 'Saule', Арман: 'Arman', Динара: 'Dinara', Ермек: 'Yermek', Мадина: 'Madina', Тимур: 'Timur', Асель: 'Assel', Данияр: 'Daniyar' };
const botName = (first: string) => `${t('Бот')} ${lang() === 'en' ? (BOT_LATIN[first] ?? first) : first}`;
function localName(name: string): string {
  if (SERVER_NAMES.has(name)) return t(name);
  return BOT_NAME.test(name) ? botName(name.slice(4)) : name;
}
function localizeNames(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(localizeNames);
  if (v && typeof v === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(v)) out[key] = typeof val === 'string' && /name$/i.test(key) ? localName(val) : localizeNames(val);
    return out;
  }
  return v;
}
