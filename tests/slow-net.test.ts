// Раунд 18: медленная сеть и холодный старт.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { isConnectError } from '../src/server/app';
import { api, ApiError, REQUEST_TIMEOUT_MS } from '../src/web/lib/api';

describe('холодный старт базы', () => {
  it('ошибки подключения к базе распознаются (в т.ч. вложенные в cause)', () => {
    expect(isConnectError(Object.assign(new Error('x'), { code: 'ECONNREFUSED' }))).toBe(true);
    expect(isConnectError(new Error('timeout exceeded when trying to connect'))).toBe(true);
    expect(isConnectError(new Error('wrap', { cause: new Error('Connection terminated due to connection timeout') }))).toBe(true);
    expect(isConnectError(new Error('duplicate key value violates unique constraint'))).toBe(false);
    expect(isConnectError(null)).toBe(false);
  });
});

describe('клиент: зависший запрос', () => {
  const realFetch = globalThis.fetch;
  afterEach(() => {
    globalThis.fetch = realFetch;
    vi.useRealTimers();
  });

  it('через REQUEST_TIMEOUT_MS запрос обрывается ошибкой «нет связи», а не висит вечно', async () => {
    vi.useFakeTimers();
    globalThis.fetch = ((_: unknown, init: RequestInit) =>
      new Promise((_, reject) => init.signal!.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' }))))) as typeof fetch;
    const p = api('/me');
    const caught = p.catch((e) => e);
    await vi.advanceTimersByTimeAsync(REQUEST_TIMEOUT_MS + 10);
    const e = await caught;
    expect(e).toBeInstanceOf(ApiError);
    expect((e as ApiError).code).toBe('network');
  });

  it('отмена снаружи (react-query) остаётся отменой, а не ошибкой сети', async () => {
    globalThis.fetch = ((_: unknown, init: RequestInit) =>
      new Promise((_, reject) => init.signal!.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' }))))) as typeof fetch;
    const ctl = new AbortController();
    const p = api('/me', { signal: ctl.signal }).catch((e) => e);
    ctl.abort();
    const e = await p;
    expect(e).not.toBeInstanceOf(ApiError);
    expect((e as Error).name).toBe('AbortError');
  });
});
