/**
 * Последовательное автосохранение: один запрос в полёте, «сохранено» = подтверждено сервером.
 * Правки, сделанные пока запрос летит, не теряются: по ответу сверяемся и досылаем разницу.
 */
export type FlushResult = 'saved' | 'clean' | 'busy' | 'error';

export function createSerialSaver<T, R = unknown>(opts: {
  initial: T;
  same: (a: T, b: T) => boolean;
  send: (v: T) => Promise<R>;
  onSaved?: (r: R, v: T) => void;
}) {
  let saved = opts.initial;
  let latest = opts.initial;
  let inflight = false;
  let lastError: unknown = null;
  const flush = async (): Promise<FlushResult> => {
    if (inflight) return 'busy';
    const v = latest;
    if (opts.same(v, saved)) return 'clean';
    inflight = true;
    try {
      const r = await opts.send(v);
      saved = v;
      opts.onSaved?.(r, v);
    } catch (e) {
      lastError = e;
      inflight = false;
      return 'error';
    }
    inflight = false;
    if (!opts.same(latest, v)) return flush();
    return 'saved';
  };
  return {
    set(v: T) {
      latest = v;
    },
    dirty: () => !opts.same(latest, saved),
    /** Последняя ошибка отправки — для текста тоста. */
    get lastError() {
      return lastError;
    },
    flush,
  };
}
