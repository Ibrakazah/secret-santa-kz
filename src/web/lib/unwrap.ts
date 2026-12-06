/**
 * Отметка «коробка с получателем уже распакована» — по одной на группу.
 * В ключе только id группы: ни имени получателя, ни чего-либо о паре на устройстве не остаётся.
 */
export const UNWRAP_PREFIX = 'santa:unwrapped:';
export const unwrapKey = (groupId: string) => `${UNWRAP_PREFIX}${groupId}`;

type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> & { key?: Storage['key']; length?: number };
const store = (): Store | null => {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
};

// запасная память на вкладку: если хранилище недоступно, коробка не вернётся до перезагрузки
const mem = new Set<string>();

export function isUnwrapped(groupId: string, s: Store | null = store()): boolean {
  if (mem.has(groupId)) return true;
  try {
    return s?.getItem(unwrapKey(groupId)) === '1';
  } catch {
    // нет доступа к хранилищу — не мучаем коробкой при каждом заходе
    return true;
  }
}

export function markUnwrapped(groupId: string, s: Store | null = store()) {
  mem.add(groupId);
  try {
    s?.setItem(unwrapKey(groupId), '1');
  } catch {
    /* приватный режим */
  }
}

/** Снова показать распаковку (для повтора на демо) и при смене аккаунта. Возвращает число снятых отметок. */
export function clearUnwrapped(s: Store | null = store()): number {
  mem.clear();
  try {
    if (!s || typeof s.key !== 'function' || typeof s.length !== 'number') return 0;
    const keys: string[] = [];
    for (let i = 0; i < s.length; i++) {
      const k = s.key(i);
      if (k?.startsWith(UNWRAP_PREFIX)) keys.push(k);
    }
    keys.forEach((k) => s.removeItem(k));
    return keys.length;
  } catch {
    return 0;
  }
}

/**
 * Отметка «бант на экране раскрытия развязан» (пары увидены). Тот же префикс — снимается вместе с остальными при смене аккаунта.
 * По ней шпаргалка пробной группы засчитывает последний шаг: «Раскрыть сейчас» без просмотра церемонии ещё не конец цикла.
 */
const revealId = (groupId: string) => `reveal:${groupId}`;
export const isRevealUnwrapped = (groupId: string, s: Store | null = store()) => isUnwrapped(revealId(groupId), s);
export const markRevealUnwrapped = (groupId: string, s: Store | null = store()) => markUnwrapped(revealId(groupId), s);
