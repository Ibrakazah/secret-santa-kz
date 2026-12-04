import { describe, expect, it } from 'vitest';
import { createSerialSaver } from '../src/web/lib/serialSaver';
import { clearDrafts, draftKey, readDraft, writeDraft } from '../src/web/lib/drafts';

/** Простейший Storage в памяти: тесты идут в node, без DOM. */
function memStorage(): Storage {
  const m = new Map<string, string>();
  return {
    get length() {
      return m.size;
    },
    key: (i: number) => [...m.keys()][i] ?? null,
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, String(v)),
    removeItem: (k: string) => void m.delete(k),
    clear: () => m.clear(),
  };
}

describe('черновики чата (анонимность сторон)', () => {
  it('черновик получателю не виден в чате «Моему Санте»', () => {
    const s = memStorage();
    writeDraft(draftKey('g1', 'recipient'), 'я твой Санта, это Тимур', s);
    expect(readDraft(draftKey('g1', 'santa'), s)).toBe('');
    expect(readDraft(draftKey('g1', 'recipient'), s)).toBe('я твой Санта, это Тимур');
    expect(draftKey('g1', 'recipient')).not.toBe(draftKey('g1', 'santa'));
  });

  it('пустой текст удаляет черновик; смена аккаунта стирает все черновики', () => {
    const s = memStorage();
    writeDraft(draftKey('g1', 'santa'), 'привет', s);
    writeDraft(draftKey('g2', 'recipient'), 'ещё', s);
    s.setItem('other', 'x');
    writeDraft(draftKey('g1', 'santa'), '', s);
    expect(s.getItem(draftKey('g1', 'santa'))).toBeNull();
    clearDrafts(s);
    expect(s.length).toBe(1);
    expect(s.getItem('other')).toBe('x');
  });
});

describe('автосохранение «О чём важно знать»', () => {
  type V = { sizes: string };
  const same = (a: V, b: V) => a.sizes === b.sizes;

  it('правка во время медленного PUT досылается после ответа, а не теряется', async () => {
    const sent: string[] = [];
    let release!: () => void;
    const saver = createSerialSaver<V>({
      initial: { sizes: '' },
      same,
      send: (v) => {
        sent.push(v.sizes);
        return sent.length === 1 ? new Promise<void>((r) => (release = r)) : Promise.resolve();
      },
    });
    saver.set({ sizes: 'S' });
    const first = saver.flush();
    saver.set({ sizes: 'M' });
    expect(await saver.flush()).toBe('busy'); // второй вызов не шлёт параллельный запрос
    release();
    expect(await first).toBe('saved');
    expect(sent).toEqual(['S', 'M']);
    expect(saver.dirty()).toBe(false);
  });

  it('ошибка оставляет форму «грязной», повтор отправляет снова', async () => {
    let fail = true;
    const sent: string[] = [];
    const saver = createSerialSaver<V>({
      initial: { sizes: '' },
      same,
      send: async (v) => {
        sent.push(v.sizes);
        if (fail) throw new Error('504');
      },
    });
    saver.set({ sizes: 'L' });
    expect(await saver.flush()).toBe('error');
    expect(saver.dirty()).toBe(true);
    expect(saver.lastError).toBeInstanceOf(Error);
    fail = false;
    expect(await saver.flush()).toBe('saved');
    expect(sent).toEqual(['L', 'L']);
  });

  it('без изменений ничего не отправляет', async () => {
    let n = 0;
    const saver = createSerialSaver<V>({ initial: { sizes: 'M' }, same, send: async () => void n++ });
    saver.set({ sizes: 'M' });
    expect(await saver.flush()).toBe('clean');
    expect(n).toBe(0);
  });
});
