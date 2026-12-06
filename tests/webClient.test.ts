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

describe('сервер просыпается (холодный старт)', () => {
  it('503 с пометкой загрузки повторяется сам, даже POST; обычный 503 — нет', async () => {
    const { vi } = await import('vitest');
    const { api, ApiError, BOOT_HEADER } = await import('../src/web/lib/api');
    vi.useFakeTimers();
    const boot = () => new Response('{"error":{"code":"internal"}}', { status: 503, headers: { [BOOT_HEADER]: '1' } });
    const calls: string[] = [];
    const replies = [boot(), boot(), Response.json({ ok: 1 })];
    globalThis.fetch = (async (_u: string, init: RequestInit) => (calls.push(init.method!), replies.shift()!)) as typeof fetch;
    const p = api<{ ok: number }>('/auth/mock-register', { body: { name: 'A' } });
    await vi.runAllTimersAsync();
    expect(await p).toEqual({ ok: 1 });
    expect(calls).toEqual(['POST', 'POST', 'POST']);

    calls.length = 0;
    replies.push(new Response('{"error":{"code":"internal"}}', { status: 503 }));
    const q = api('/x').catch((e) => e);
    await vi.runAllTimersAsync();
    expect(await q).toBeInstanceOf(ApiError);
    expect(calls).toHaveLength(1);
    vi.useRealTimers();
  });
});

describe('раунд атак №30: initData в обычном браузере', () => {
  const withWindow = async (w: Record<string, unknown>, fn: (isMiniApp: () => boolean) => void) => {
    const g = globalThis as unknown as { window?: unknown };
    const prev = g.window;
    g.window = w;
    try {
      const { isMiniApp } = await import('../src/web/lib/telegram');
      fn(isMiniApp);
    } finally {
      g.window = prev;
    }
  };
  it('#tgWebAppData=… в обычной вкладке не делает её Mini App, в клиенте Telegram — делает', async () => {
    const tg = { Telegram: { WebApp: { initData: 'user=%7B%7D&hash=x' } } };
    const plain: Record<string, unknown> = { ...tg };
    plain.parent = plain;
    await withWindow(plain, (isMiniApp) => expect(isMiniApp()).toBe(false));
    const mobile: Record<string, unknown> = { ...tg, TelegramWebviewProxy: {} };
    mobile.parent = mobile;
    await withWindow(mobile, (isMiniApp) => expect(isMiniApp()).toBe(true));
    await withWindow({ ...tg, parent: {} }, (isMiniApp) => expect(isMiniApp()).toBe(true));
  });
});

describe('мелочи: пасхалка с санями и счётчики вечеринки', () => {
  it('сани — на седьмой ноте в пределах 5 секунд; медленная игра и следующая нота после пасхалки их не вызывают', async () => {
    const { makeTapCounter } = await import('../src/web/lib/easter');
    const tap = makeTapCounter(7, 5000);
    const hits = [0, 500, 1000, 1500, 2000, 2500, 3000].map((t) => tap(t));
    expect(hits).toEqual([false, false, false, false, false, false, true]);
    expect(tap(3100)).toBe(false); // серия обнулилась
    const slow = makeTapCounter(7, 5000);
    expect([0, 1000, 2000, 3000, 4000, 5000, 6000, 7000].some((t) => slow(t))).toBe(false);
  });

  it('счётчик докручивается к цели и не перелетает её', async () => {
    const { countStep } = await import('../src/web/lib/easter');
    expect(countStep(12, 0)).toBe(0);
    expect(countStep(12, 1)).toBe(12);
    expect(countStep(12, 2)).toBe(12);
    const mid = countStep(12, 0.5);
    expect(mid).toBeGreaterThan(6); // ease-out: к середине больше половины
    expect(mid).toBeLessThan(12);
  });

  it('раунд атак №31: на проекторе «докручиваются» только «12» и «3/5», а «3 + 2» — нет (иначе мелькает «0 + 2»)', async () => {
    const { countable } = await import('../src/web/lib/easter');
    expect(countable('12')).toEqual({ n: 12, rest: '' });
    expect(countable('3/5')).toEqual({ n: 3, rest: '/5' });
    expect(countable('3 + 2')).toBeNull();
    expect(countable('12:30')).toBeNull();
    expect(countable('3.5')).toBeNull();
  });
});

describe('мелочи: пароль для саней с клавиатуры', () => {
  it('«santa», «санта», «хохохо» в конце набранного — да; посторонние буквы — нет', async () => {
    const { matchesSecret } = await import('../src/web/lib/easter');
    expect(matchesSecret('xxsanta')).toBe(true);
    expect(matchesSecret('санта')).toBe(true);
    expect(matchesSecret('ахохохо')).toBe(true);
    expect(matchesSecret('santas')).toBe(false);
    expect(matchesSecret('sant')).toBe(false);
  });
});

describe('тестовая защита: экран входа', () => {
  it('«Войти под своим именем» стоит над демо-героями, герои подписаны как демо-вход', async () => {
    const { readFileSync } = await import('node:fs');
    const src = readFileSync(new URL('../src/web/pages/Auth.tsx', import.meta.url), 'utf8');
    expect(src.indexOf('className="auth-own"')).toBeGreaterThan(0);
    expect(src.indexOf('className="auth-own"')).toBeLessThan(src.indexOf('className="user-grid"'));
    expect(src).toContain('Демо-вход: выберите героя');
  });
});

describe('тестовая защита, раунд 2: гость по приглашению', () => {
  it('после входа по «Войти и вступить» возвращаемся на приглашение с автовступлением; другие адреса не трогаем', async () => {
    const { afterAuth, AUTO_JOIN_PARAM } = await import('../src/web/lib/queryClient');
    expect(afterAuth('/j/ABC123')).toBe(`/j/ABC123?${AUTO_JOIN_PARAM}=1`);
    expect(afterAuth('/')).toBe('/');
    expect(afterAuth('/g/123')).toBe('/g/123');
    expect(afterAuth('/j/ABC?x=1')).toBe('/j/ABC?x=1');
  });

  it('на экране входа по приглашению демо-герои свёрнуты, а вступление идёт само один раз', async () => {
    const { readFileSync } = await import('node:fs');
    const auth = readFileSync(new URL('../src/web/pages/Auth.tsx', import.meta.url), 'utf8');
    expect(auth).toContain('users.data && !invite');
    expect(auth).toContain("t('Войти демо-героем')");
    expect(auth).toContain("invite ? t('По имени') : t('Выбрать героя')");
    expect(auth).not.toMatch(/resetSession\(next\)/);
    const join = readFileSync(new URL('../src/web/pages/Join.tsx', import.meta.url), 'utf8');
    expect(join).toMatch(/autoJoin && canJoin && !tried\.current/);
  });
});

describe('ревью экранов 6.12', () => {
  it('на пустой главной «Попробовать за минуту» идёт первой; подпись про ботов читается на тёмной панели; после раскрытия нет «это тайна»', async () => {
    const { readFileSync } = await import('node:fs');
    const rd = (f: string) => readFileSync(new URL(f, import.meta.url), 'utf8');
    const home = rd('../src/web/pages/Home.tsx');
    const empty = home.slice(home.indexOf('list.length === 0'));
    expect(empty.indexOf('<SandboxButton />')).toBeLessThan(empty.indexOf('<CodeForm />'));
    expect(rd('../src/web/group/ProgressBlock.tsx')).toContain('on-dark small progress-note');
    expect(rd('../src/web/group/GiveTab.tsx')).toContain("group.status === 'revealed' ? t('Пары раскрыты");
  });
});

describe('проба в одно касание и шар после жеребьёвки', () => {
  it('экран входа ведёт на главную с параметром пробы, главная собирает группу один раз; после тасовки открывается «Кому я дарю»', async () => {
    const { TRY_PATH, TRY_PARAM } = await import('../src/web/lib/queryClient');
    expect(TRY_PATH).toBe(`/?${TRY_PARAM}=1`);
    const { readFileSync } = await import('node:fs');
    const rd = (f: string) => readFileSync(new URL(f, import.meta.url), 'utf8');
    const auth = rd('../src/web/pages/Auth.tsx');
    expect(auth).toContain('resetSession(TRY_PATH)');
    expect(auth).toContain('mockOn && !invite && ('); // по приглашению и без демо-режима кнопки нет
    const sb = rd('../src/web/components/home/SandboxButton.tsx');
    // собирает только по одноразовой метке экрана входа (takeIntent), один запрос POST /groups/sandbox
    expect(sb).toMatch(/if \(!me \|\| me\.isDemo\) return;\s+if \(auto\) setSp\(\{\}, \{ replace: true \}\);\s+if \(takeIntent\(TRY_PATH\)\) void run\(\);/);
    expect(sb).toContain("'/groups/sandbox'");
    expect(rd('../src/web/group/DrawBlock.tsx')).toContain('nav(`/g/${id}/give`)');
  });
});

describe('раунд атак №39: параметры автодействий из чужой ссылки', () => {
  it('?join=1 и ?try=1 срабатывают только по одноразовой метке нашего экрана входа, в той же вкладке', async () => {
    const { afterAuth, markIntent, takeIntent, TRY_PATH } = await import('../src/web/lib/queryClient');
    const s = memStorage();
    expect(takeIntent('/j/ABC123', s)).toBe(false); // чужая ссылка /j/ABC123?join=1 — метки нет
    expect(afterAuth('/j/ABC123', s)).toBe('/j/ABC123?join=1');
    expect(takeIntent('/j/OTHER1', s)).toBe(false); // метка привязана к своему коду
    expect(takeIntent('/j/ABC123', s)).toBe(true);
    expect(takeIntent('/j/ABC123', s)).toBe(false); // одноразовая: «назад» и повтор ссылки не вступают снова
    expect(afterAuth('/g/1', s)).toBe('/g/1');
    expect(takeIntent('/g/1', s)).toBe(false);
    expect(takeIntent(TRY_PATH, s)).toBe(false); // чужая /?try=1 группу не создаёт
    markIntent(TRY_PATH, s);
    expect(takeIntent(TRY_PATH, s)).toBe(true);
    expect(takeIntent(TRY_PATH, null)).toBe(false); // без хранилища — просто кнопка
  });

  it('вступление и проба вызывают действие только после takeIntent', async () => {
    const { readFileSync } = await import('node:fs');
    const rd = (f: string) => readFileSync(new URL(f, import.meta.url), 'utf8');
    expect(rd('../src/web/pages/Join.tsx')).toContain('if (takeIntent(`/j/${code}`)) join.mutate();');
    expect(rd('../src/web/pages/Auth.tsx')).toContain('markIntent(TRY_PATH), resetSession(TRY_PATH)');
  });
});

describe('раунд атак №46: язык демо-героя', () => {
  it('фронт не подхватывает язык общего демо-героя из профиля', async () => {
    const { readFileSync } = await import('node:fs');
    const rd = (f: string) => readFileSync(new URL(f, import.meta.url), 'utf8');
    expect(rd('../src/web/App.tsx')).toContain('useLangSync(!!me, me?.isDemo ? undefined : me?.lang)');
    expect(rd('../src/web/components/Header.tsx')).toContain('serverLang={me?.isDemo ? undefined : me?.lang}');
  });
});

describe('тестовая защита: анонимность видна организатору', () => {
  it('плашка показывает ответ сервера как есть — лишнее поле не спрячется', async () => {
    const { serverReplyPreview, ANON_README_URL } = await import('../src/web/lib/anonProof');
    expect(serverReplyPreview({ total: 6, bought: 2, received: 0 })).toBe('{"total":6, "bought":2, "received":0}');
    // без белого списка полей: если сервер отдаст организатору имя, оно окажется на экране
    expect(serverReplyPreview({ total: 1, santaName: 'Тимур' })).toContain('Тимур');
    expect(ANON_README_URL).toBe('https://github.com/Ibrakazah/secret-santa-kz#как-устроена-анонимность');
  });

  it('плашка стоит рядом со счётчиками и переведена', async () => {
    const { readFileSync } = await import('node:fs');
    const rd = (f: string) => readFileSync(new URL(f, import.meta.url), 'utf8');
    const manage = rd('../src/web/group/ProgressBlock.tsx');
    expect(manage).toContain('<OrganizerSees reply={p} />');
    expect(manage).toContain("t('Кто кому дарит — не видите даже вы.')");
    for (const f of ['../src/web/i18n/en.ts', '../src/web/i18n/kk.ts']) {
      expect(rd(f)).toContain("'Вы видите только числа.':");
      expect(rd(f)).toContain("'Как это проверено':");
    }
  });
});

describe('вкладки группы: клавиатура и блок прогресса', () => {
  it('смена вкладки не меняет ключ экрана — страница группы не перемонтируется, фокус остаётся на вкладке', async () => {
    const { screenKey } = await import('../src/web/lib/tabs');
    expect(screenKey('/g/abc/people')).toBe('/g/abc');
    expect(screenKey('/g/abc/manage')).toBe('/g/abc');
    expect(screenKey('/g/abc/manage/')).toBe('/g/abc');
    expect(screenKey('/g/abc')).toBe('/g/abc');
    expect(screenKey('/g/abc')).not.toBe(screenKey('/g/xyz/people'));
    expect(screenKey('/profile')).toBe('/profile');
    const { readFileSync } = await import('node:fs');
    const rd = (f: string) => readFileSync(new URL(f, import.meta.url), 'utf8');
    expect(rd('../src/web/App.tsx')).not.toContain('<Boundary key={pathname}>');
    expect(rd('../src/web/pages/Group.tsx')).toContain('onKeyDown={onTablistKeyDown}');
  });

  it('стрелки шагают от сфокусированной вкладки, а не от выбранной; горизонтальный список не перехватывает ↑/↓', async () => {
    const { onTablistKeyDown } = await import('../src/web/lib/tabs');
    const log = { focus: [] as number[], click: [] as number[] };
    const mk = (i: number, sel: boolean) => ({
      getAttribute: (n: string) => (n === 'aria-selected' ? String(sel) : null),
      focus: () => log.focus.push(i),
      click: () => log.click.push(i),
    });
    const tabs = [mk(0, false), mk(1, true), mk(2, false)];
    const g = globalThis as unknown as { document?: { activeElement: unknown } };
    const prev = g.document;
    g.document = { activeElement: tabs[0] };
    const press = (key: string) => {
      let prevented = false;
      onTablistKeyDown({
        key,
        preventDefault: () => (prevented = true),
        currentTarget: { getAttribute: () => null, querySelectorAll: () => tabs },
      } as never);
      return prevented;
    };
    try {
      expect(press('ArrowRight')).toBe(true);
      expect(log.focus.at(-1)).toBe(1); // с вкладки 0 на 1, хотя выбрана 1
      g.document = { activeElement: tabs[2] };
      press('ArrowRight');
      expect(log.focus.at(-1)).toBe(0); // по кругу
      press('End');
      expect(log.click.at(-1)).toBe(2);
      press('Home');
      expect(log.click.at(-1)).toBe(0);
      expect(press('ArrowDown')).toBe(false);
    } finally {
      g.document = prev;
    }
  });

  it('прогресс: без легенды-дубля, кольца видны на любой ширине, цифры не шрифтом Unbounded', async () => {
    const { readFileSync } = await import('node:fs');
    const rd = (f: string) => readFileSync(new URL(f, import.meta.url), 'utf8');
    expect(rd('../src/web/group/ProgressBlock.tsx')).not.toContain('progress-legend');
    const css = rd('../src/web/styles/group.css');
    expect(css).not.toMatch(/\.progress-rings\s*\{\s*display:\s*none/);
    expect(css).toMatch(/\.progress-sum b \{[^}]*var\(--font-body\)[^}]*tabular-nums/);
    expect(rd('../src/web/styles.css')).toMatch(/\.ring-num \{[^}]*var\(--font-body\)/);
  });
});
