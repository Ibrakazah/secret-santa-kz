import type { ChatSide } from '../../shared/api';

/** Черновики чатов: у каждой стороны свой ключ — текст получателю не попадёт в чат «Моему Санте». */
export const DRAFT_PREFIX = 'santa-draft:';
export const draftKey = (groupId: string, side: ChatSide) => `${DRAFT_PREFIX}${groupId}:${side}`;

type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> & { key?: Storage['key']; length?: number };
const store = (): Store | null => {
  try {
    return typeof sessionStorage === 'undefined' ? null : sessionStorage;
  } catch {
    return null;
  }
};

export function readDraft(k: string, s: Store | null = store()): string {
  try {
    return s?.getItem(k) ?? '';
  } catch {
    return '';
  }
}

export function writeDraft(k: string, v: string, s: Store | null = store()) {
  try {
    if (!s) return;
    if (v) s.setItem(k, v);
    else s.removeItem(k);
  } catch {
    /* приватный режим: черновик просто не сохраняется */
  }
}

/** Смена аккаунта: черновики прежнего пользователя следующему не достаются. */
export function clearDrafts(s: Storage | null = store() as Storage | null) {
  try {
    if (!s) return;
    const keys: string[] = [];
    for (let i = 0; i < s.length; i++) {
      const k = s.key(i);
      if (k?.startsWith(DRAFT_PREFIX)) keys.push(k);
    }
    keys.forEach((k) => s.removeItem(k));
  } catch {
    /* нет доступа к хранилищу */
  }
}
