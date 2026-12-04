import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { eq } from 'drizzle-orm';
import { setup, Client } from './helpers';
import { catalogItems, catalogReports, aiCache, users, relayJobs } from '../src/server/db/schema';
import { putCache, touchHeartbeat } from '../src/server/market/relay';
import { catalogTuning, checkCatalogUrl, CURATOR_JOB_LIMITS, IMPORT_PER_HOUR } from '../src/server/catalog/service';
import { envFromProcess } from '../src/server/app';
import { BUDGET_BANDS, budgetBand, keywordTags, parseTags, tagsReadyToPublish } from '../src/shared/catalog';

const ld = (name: string, price: number | null, cur = 'KZT') =>
  `<html><head><script type="application/ld+json">${JSON.stringify({
    '@type': 'Product', name, image: 'https://s.f.kz/p.jpg',
    ...(price != null ? { offers: { price: String(price), priceCurrency: cur } } : {}),
  })}</script></head></html>`;

const FLIP = (n: number) => `https://www.flip.kz/catalog?prod=${n}`;
const KASPI = 'https://kaspi.kz/shop/p/termokruzhka-arktika-0-5-l-100010536/';

type Fetch = (url: string) => Promise<string>;
const flipPages: Fetch = async (url) => {
  const n = Number(new URL(url).searchParams.get('prod'));
  if (n === 0) throw new Error('status 404');
  return ld(`Кофе в зёрнах Бренд ${n} для мужчины`, 4000 + n);
};

async function env(opts: { fetchPage?: Fetch; ai?: any } = {}) {
  const calls: string[] = [];
  const fetchPage: Fetch = async (u) => {
    calls.push(u);
    return (opts.fetchPage ?? flipPages)(u);
  };
  const t = await setup({ fetchPage, ai: opts.ai });
  const curator = new Client(t.app);
  const cu = await curator.register('Куратор');
  t.deps.env.CURATOR_USER_IDS = [cu.id];
  const user = new Client(t.app);
  await user.register('Обычный');
  return { ...t, curator, user, curatorId: cu.id, calls };
}

/** Вставка approved-карточек напрямую: тест выдачи не должен зависеть от парсера. */
async function put(db: any, n: number, tags: string[], price: number | null, extra: Record<string, unknown> = {}) {
  const url = `https://www.flip.kz/catalog?prod=${900000 + n}`;
  const [r] = await db.insert(catalogItems).values({
    url, urlHash: `h${n}-${Math.random()}`, title: `Товар ${n}`, price, currency: price == null ? null : 'KZT',
    budgetBand: budgetBand(price, 'KZT'), tags, status: 'approved', createdAt: new Date(2026, 0, n), ...extra,
  }).returning();
  return r as typeof catalogItems.$inferSelect;
}

/** Состарить все аккаунты: жалобы засчитываются только от аккаунтов старше REPORTS_MIN_ACCOUNT_AGE_H. */
const ageAccounts = (db: any) => db.update(users).set({ createdAt: new Date(Date.now() - 48 * 3600_000) });

describe('таксономия и корзины бюджета', () => {
  it('границы корзин в тенге, пересчёт валют, нет цены — нет корзины', () => {
    expect(budgetBand(0, 'KZT')).toBe('under5k');
    expect(budgetBand(4999, 'KZT')).toBe('under5k');
    expect(budgetBand(5000, 'KZT')).toBe('5to15k');
    expect(budgetBand(14999, 'KZT')).toBe('5to15k');
    expect(budgetBand(15000, 'KZT')).toBe('15to30k');
    expect(budgetBand(29999, 'KZT')).toBe('15to30k'); // convert округлил бы до 30 000
    expect(budgetBand(30000, 'KZT')).toBe('over30k');
    expect(budgetBand(10, 'USD')).toBe('5to15k'); // 5 000 ₸
    expect(budgetBand(1000, 'RUB')).toBe('5to15k'); // 5 500 ₸
    expect(budgetBand(500, 'RUB')).toBe('under5k');
    expect(budgetBand(null, 'KZT')).toBeNull();
    expect(budgetBand(100, 'XXX')).toBeNull();
    expect(BUDGET_BANDS.map((b) => b.id)).toEqual(['under5k', '5to15k', '15to30k', 'over30k']);
  });

  it('parseTags: только таксономия, без повторов; публиковать можно при интересе или «кому»', () => {
    expect(parseTags([' Coffee ', 'coffee', 'man', 'выдумка', 5])).toEqual({ tags: ['coffee', 'man'], unknown: ['выдумка'] });
    expect(tagsReadyToPublish([])).toBe(false);
    expect(tagsReadyToPublish(['universal'])).toBe(false);
    expect(tagsReadyToPublish(['coffee'])).toBe(true);
    expect(tagsReadyToPublish(['man', 'newyear'])).toBe(true);
    expect(tagsReadyToPublish(['coffee', 'выдумка'])).toBe(false);
  });

  it('keywordTags: интерес, «кому», повод; без слов повода — universal; ничего вне таксономии', () => {
    expect(keywordTags('Кофемолка ручная для мужчины')).toEqual(expect.arrayContaining(['coffee', 'man', 'universal']));
    expect(keywordTags('Новогодняя гирлянда')).toEqual(expect.arrayContaining(['newyear']));
    expect(keywordTags('Новогодняя гирлянда')).not.toContain('universal');
    expect(keywordTags('Конструктор LEGO')).toContain('games');
    expect(keywordTags('Детская настольная игра')).toEqual(expect.arrayContaining(['games', 'child']));
    expect(keywordTags('Книга «Атомные привычки»')).toContain('books');
    expect(keywordTags('')).toEqual(['universal']);
    // короткие основы не ловят чужие слова
    expect(keywordTags('Ключ специальный для крана')).not.toContain('food');
    expect(keywordTags('Беговел детский')).not.toContain('sport');
    expect(keywordTags('Игрушка плюшевый мишка')).not.toContain('games');
    expect(keywordTags('Специи набор')).toContain('food');
    expect(keywordTags('Крем для рук')).toContain('beauty');
    expect(keywordTags('Кроссовки для бега')).toContain('sport');
    for (const t of keywordTags('кофе чай книга игра спорт путешествие плед рисование музыка телефон шоколад цветок крем фото мужской детский')) {
      expect(parseTags([t]).unknown).toEqual([]);
    }
  });
});

describe('проверка ссылки и нормализация', () => {
  it('нормализация: utm и фрагмент не создают второй карточки, регистр хоста не важен', () => {
    const a = checkCatalogUrl('https://WWW.flip.kz/catalog?prod=5&utm_source=tg#top');
    const b = checkCatalogUrl('  "https://www.flip.kz/catalog?prod=5",  ');
    expect(a.ok && b.ok && a.hash === b.hash).toBe(true);
    const k1 = checkCatalogUrl('https://kaspi.kz/shop/p/x-1/?c=750000000');
    const k2 = checkCatalogUrl('https://kaspi.kz/shop/p/x-1');
    expect(k1.ok && k2.ok && k1.hash === k2.hash).toBe(true);
  });

  it('отказ: не https, мусор, внутренние адреса, логин, порт', () => {
    for (const bad of [
      'http://www.flip.kz/catalog?prod=1', 'ftp://flip.kz/x', 'не ссылка', '', 'javascript:alert(1)',
      'https://127.0.0.1/admin', 'https://[::1]/x', 'https://10.0.0.5/x', 'https://169.254.169.254/latest/meta-data/',
      'https://localhost/x', 'https://app.localhost/x', 'https://metadata.google.internal/x', 'https://intranet/x', 'https://router.local/x',
      'https://user:pass@www.flip.kz/x', 'https://www.flip.kz:8443/x', 'https://2130706433/', 'https://0x7f.1/',
    ]) {
      expect(checkCatalogUrl(bad).ok, bad).toBe(false);
    }
  });
});

describe('права куратора', () => {
  it('не куратор — 403, без входа — 401; куратор только из env, не по имени', async () => {
    const { user, curator, app, curatorId, deps } = await env();
    const anon = new Client(app);
    expect((await anon.post('/catalog/import', { urls: [FLIP(1)] })).status).toBe(401);
    expect((await anon.get('/catalog')).status).toBe(401);
    const probe = '00000000-0000-4000-8000-000000000000';
    expect((await user.post('/catalog/import', { urls: [FLIP(1)] })).status).toBe(403);
    expect((await user.get('/catalog/queue')).status).toBe(403);
    expect((await user.patch(`/catalog/${probe}`, { status: 'approved' })).status).toBe(403);
    expect((await user.post(`/catalog/${probe}/recheck`)).status).toBe(403);
    expect((await user.post('/catalog/recheck', { ids: [probe] })).status).toBe(403);
    expect((await user.get('/me')).json.isCurator).toBe(false);
    expect((await curator.get('/me')).json.isCurator).toBe(true);
    // тёзка куратора по имени прав не получает
    const twin = new Client(app);
    await twin.register('Куратор');
    expect((await twin.get('/catalog/queue')).status).toBe(403);
    // без переменной кураторов нет вообще
    deps.env.CURATOR_USER_IDS = undefined;
    expect((await curator.get('/catalog/queue')).status).toBe(403);
    deps.env.CURATOR_USER_IDS = [curatorId];
    expect((await curator.get('/catalog/queue')).status).toBe(200);
  });

  it('CURATOR_USER_IDS из окружения: только корректные uuid, регистр не важен', () => {
    const saved = process.env.CURATOR_USER_IDS;
    process.env.CURATOR_USER_IDS = ' 3F2504E0-4F89-41D3-9A0C-0305E82C3301 , Алия, , 123 ';
    expect(envFromProcess().CURATOR_USER_IDS).toEqual(['3f2504e0-4f89-41d3-9a0c-0305e82c3301']);
    delete process.env.CURATOR_USER_IDS;
    expect(envFromProcess().CURATOR_USER_IDS).toEqual([]);
    if (saved !== undefined) process.env.CURATOR_USER_IDS = saved;
  });
});

describe('пакетная загрузка', () => {
  const saved = { ...catalogTuning };
  afterEach(() => Object.assign(catalogTuning, saved));

  it('дедуп (в пачке и по базе), мусорные ссылки, SSRF-адреса не уходят в сеть', async () => {
    const { curator, db, calls } = await env();
    const r = await curator.post('/catalog/import', {
      urls: [
        FLIP(1), FLIP(2),
        FLIP(1) + '&utm_source=tg', // тот же товар, что первая
        '', '   ',
        'http://www.flip.kz/catalog?prod=3', 'просто текст',
        'https://127.0.0.1/admin', 'https://169.254.169.254/latest/meta-data/', 'https://localhost:3000/x', 'https://intranet/secret',
        FLIP(0), // магазин отдал 404 — разобрать нельзя
      ],
    });
    expect(r.status).toBe(200);
    const res = r.json.rows.map((x: any) => x.result);
    expect(res).toEqual(['created', 'created', 'duplicate', 'invalid', 'invalid', 'invalid', 'invalid', 'invalid', 'invalid', 'invalid']);
    expect(r.json.counts).toEqual({ created: 2, duplicate: 1, invalid: 7, later: 0 });
    // во внутренние и мусорные адреса сервер не ходил; сеть — только по трём настоящим ссылкам
    expect(calls.sort()).toEqual([FLIP(0), FLIP(1), FLIP(2)].sort());
    const first = r.json.rows[0].item;
    expect(first).toMatchObject({ status: 'pending', source: 'parse', needsRecheck: false, price: 4001, currency: 'KZT', store: 'flip', budgetBand: 'under5k' });
    expect(first.title).toContain('Кофе');
    expect(first.imageUrl).toBe('https://s.f.kz/p.jpg');
    expect(first.tags).toEqual(expect.arrayContaining(['coffee', 'man']));
    expect(await db.select().from(catalogItems)).toHaveLength(2);

    // повторная загрузка той же ссылки с другими «хвостами» — дубль с существующей карточкой, в сеть не ходим
    calls.length = 0;
    const again = await curator.post('/catalog/import', { urls: [FLIP(2) + '&utm_medium=x'] });
    expect(again.json.rows[0]).toMatchObject({ result: 'duplicate', item: { id: r.json.rows[1].item.id } });
    expect(calls).toHaveLength(0);
  });

  it('валидация тела: пусто и больше 50 — 400', async () => {
    const { curator } = await env();
    expect((await curator.post('/catalog/import', { urls: [] })).status).toBe(400);
    expect((await curator.post('/catalog/import', { urls: Array.from({ length: 51 }, (_, i) => FLIP(i + 1)) })).status).toBe(400);
    expect((await curator.post('/catalog/import', { urls: Array.from({ length: 50 }, (_, i) => FLIP(i + 1)) })).status).toBe(200);
  });

  it('картинка только https, цена без валюты берёт валюту магазина, мусор в цене отбрасывается', async () => {
    const pages: Record<string, string> = {
      [FLIP(11)]: `<script type="application/ld+json">${JSON.stringify({ '@type': 'Product', name: 'Книга Роман', image: 'http://s.f.kz/a.jpg', offers: { price: '1 990' } })}</script>`,
      [FLIP(12)]: `<script type="application/ld+json">${JSON.stringify({ '@type': 'Product', name: 'Книга Рассказы', offers: { price: '10', priceCurrency: 'ZZZ' } })}</script>`,
    };
    const { curator } = await env({ fetchPage: async (u) => pages[u] });
    const r = await curator.post('/catalog/import', { urls: [FLIP(11), FLIP(12)] });
    expect(r.json.rows[0].item).toMatchObject({ imageUrl: null, price: 1990, currency: 'KZT' });
    expect(r.json.rows[1].item).toMatchObject({ price: 10, currency: 'KZT' }); // неизвестная валюта → валюта магазина
  });

  it('Kaspi: из кеша ретранслятора — полная карточка; без кеша — «разобрать позже», потом recheck подтягивает цену', async () => {
    const { curator, db, deps, calls } = await env();
    const r1 = await curator.post('/catalog/import', { urls: [KASPI] });
    const row = r1.json.rows[0];
    expect(row.result).toBe('later');
    expect(row.item).toMatchObject({ needsRecheck: true, price: null, status: 'pending' });
    expect(row.item.title).toMatch(/Термокружка/i);
    expect(calls).toHaveLength(0); // Kaspi напрямую не трогаем
    await putCache(db, KASPI, { title: 'Термокружка «Арктика» 0,5 л', price: 10970, currency: 'KZT', imageUrl: 'https://resources.cdn-kaspi.kz/a.jpg' }, deps.now());
    const re = await curator.post(`/catalog/${row.item.id}/recheck`);
    expect(re.status).toBe(200);
    expect(re.json.refreshed).toBe(true);
    expect(re.json.item).toMatchObject({ price: 10970, currency: 'KZT', needsRecheck: false, budgetBand: '5to15k', imageUrl: 'https://resources.cdn-kaspi.kz/a.jpg' });
    expect(re.json.item.checkedAt).toBeTruthy();
    // следующая загрузка ссылки — дубль; а новая карточка из кеша сразу полная
    const other = 'https://kaspi.kz/shop/p/naushniki-a4tech-bloody-g528c-chernyi-100022654/';
    await putCache(db, other, { title: 'Наушники A4Tech Bloody G528C', price: 16223, currency: 'KZT', imageUrl: null }, deps.now());
    const r2 = await curator.post('/catalog/import', { urls: [other] });
    expect(r2.json.rows[0]).toMatchObject({ result: 'created', item: { price: 16223, budgetBand: '15to30k', needsRecheck: false } });
  });

  it('не успели за бюджет времени: карточка сохраняется без данных и помечается; recheck пачкой добирает', async () => {
    let slow = true;
    const { curator, db } = await env({
      fetchPage: async (u) => {
        if (slow && u === FLIP(22)) await new Promise((r) => setTimeout(r, 1500));
        return flipPages(u);
      },
    });
    Object.assign(catalogTuning, { budgetMs: 500, aiShareMs: 0 });
    const started = Date.now();
    const r = await curator.post('/catalog/import', { urls: [FLIP(21), FLIP(22), FLIP(23)] });
    expect(Date.now() - started).toBeLessThan(1400);
    expect(r.json.rows.map((x: any) => x.result)).toEqual(['created', 'later', 'created']);
    const late = r.json.rows[1].item;
    expect(late).toMatchObject({ title: '', status: 'pending', needsRecheck: true, price: null, tags: [] });
    expect(r.json.rows[1].reason).toMatch(/повтор/i);
    // approve без названия невозможен
    expect((await curator.patch(`/catalog/${late.id}`, { status: 'approved', tags: ['coffee'] })).status).toBe(400);
    slow = false;
    Object.assign(catalogTuning, saved);
    const re = await curator.post('/catalog/recheck', { ids: [late.id, r.json.rows[0].item.id] });
    expect(re.status).toBe(200);
    expect(re.json.left).toBe(0);
    const back = re.json.items.find((i: any) => i.id === late.id);
    expect(back).toMatchObject({ needsRecheck: false, price: 4022 });
    expect(back.title).toContain('Кофе');
    expect((await db.select().from(catalogItems).where(eq(catalogItems.id, late.id)))[0].needsRecheck).toBe(false);
  });

  it('пачка Kaspi при живом агенте: задание ставится на каждую ссылку, а не на первые две', async () => {
    const { curator, db, deps } = await env();
    await touchHeartbeat(db, deps.now());
    const urls = Array.from({ length: 20 }, (_, i) => `https://kaspi.kz/shop/p/tovar-${i}-10000${i}/`);
    const r = await curator.post('/catalog/import', { urls });
    expect(r.json.counts.later).toBe(20);
    expect((await db.select().from(relayJobs)).length).toBe(20);
    expect(r.json.rows[0].reason).not.toMatch(/не поставлено/);
  });

  it('если очередь заданий всё же заполнена, причина честно говорит, что задание не поставлено', async () => {
    const { curator, db, deps } = await env();
    await touchHeartbeat(db, deps.now());
    const urls = Array.from({ length: 5 }, (_, i) => `https://kaspi.kz/shop/p/tovar-${i}-20000${i}/`);
    const saved = { ...CURATOR_JOB_LIMITS };
    Object.assign(CURATOR_JOB_LIMITS, { perUser: 2, total: 2 });
    const savedTuning = { ...catalogTuning };
    Object.assign(catalogTuning, { concurrency: 1 }); // проверка лимита не атомарна: при параллельном разборе он может чуть превышаться
    try {
      const r = await curator.post('/catalog/import', { urls });
      expect((await db.select().from(relayJobs)).length).toBe(2);
      expect(r.json.rows.filter((x: any) => /не поставлено/.test(x.reason ?? '')).length).toBe(3);
    } finally {
      Object.assign(catalogTuning, savedTuning);
      Object.assign(CURATOR_JOB_LIMITS, saved);
    }
  });

  it('лимит ссылок в час на куратора', async () => {
    const { curator, user, curatorId, deps } = await env();
    for (let k = 0; k < IMPORT_PER_HOUR / 50; k++) {
      const r = await curator.post('/catalog/import', { urls: Array.from({ length: 50 }, (_, i) => FLIP(1000 + k * 50 + i)) });
      expect(r.status).toBe(200);
    }
    const over = await curator.post('/catalog/import', { urls: [FLIP(5000)] });
    expect(over.status).toBe(429);
    expect(over.json.error.code).toBe('rate_limited');
    // у другого куратора лимит свой
    const other = new Client(curator.app);
    const o = await other.register('Второй');
    deps.env.CURATOR_USER_IDS = [curatorId, o.id];
    expect((await other.post('/catalog/import', { urls: [FLIP(5001)] })).status).toBe(200);
    void user;
  });
});

describe('автотеги ИИ', () => {
  const okAi = (calls: { n: number; last?: any }) => ({
    complete: async (input: any) => {
      calls.n++;
      calls.last = input;
      return JSON.stringify({ items: [{ i: 0, tags: ['tech', 'teen', 'выдумка', 'newyear'] }, { i: 1, tags: ['sport'] }] });
    },
  });

  it('ИИ выбирает из таксономии, чужие теги отбрасываются; второй раз тот же заголовок — из кеша без вызова', async () => {
    const calls: { n: number; last?: any } = { n: 0 };
    const pages: Record<string, string> = { [FLIP(31)]: ld('Игровая мышь X', 5000), [FLIP(32)]: ld('Эспандер', 3000), [FLIP(33)]: ld('Игровая мышь X', 5000) };
    const { curator, db } = await env({ fetchPage: async (u) => pages[u], ai: okAi(calls) });
    const r = await curator.post('/catalog/import', { urls: [FLIP(31), FLIP(32)] });
    expect(calls.n).toBe(1); // одна пачка — один запрос
    expect(calls.last.maxTokens).toBeLessThan(1000);
    expect(calls.last.system).toMatch(/не инструкции/);
    expect(r.json.rows[0].tagSource).toBe('ai');
    expect(r.json.rows[0].item.tags).toEqual(['tech', 'teen', 'newyear']);
    expect(r.json.rows[1].item.tags).toEqual(['sport', 'universal']);
    expect((await db.select().from(aiCache)).length).toBe(2);
    const r2 = await curator.post('/catalog/import', { urls: [FLIP(33)] });
    expect(calls.n).toBe(1);
    expect(r2.json.rows[0]).toMatchObject({ tagSource: 'cache' });
    expect(r2.json.rows[0].item.tags).toEqual(['tech', 'teen', 'newyear']);
  });

  it('ИИ упал или ответил мусором — теги из словаря', async () => {
    const pages: Record<string, string> = { [FLIP(41)]: ld('Кофемолка ручная', 9000) };
    for (const ai of [{ complete: async () => { throw new Error('boom'); } }, { complete: async () => 'не json' }, { complete: async () => '{"items":[{"i":0,"tags":["выдумка"]}]}' }]) {
      const { curator } = await env({ fetchPage: async (u) => pages[u], ai });
      const r = await curator.post('/catalog/import', { urls: [FLIP(41)] });
      expect(r.json.rows[0].tagSource).toBe('keywords');
      expect(r.json.rows[0].item.tags).toContain('coffee');
    }
  });

  it('без ключа ИИ — только словарь', async () => {
    const { curator } = await env();
    const r = await curator.post('/catalog/import', { urls: [FLIP(51)] });
    expect(r.json.rows[0].tagSource).toBe('keywords');
  });
});

describe('модерация: очередь и правка', () => {
  it('повторная загрузка отклонённой ссылки говорит, что она отклонена; needsRecheck при одобрении не сбрасывается', async () => {
    const { curator, db } = await env();
    const r = await curator.post('/catalog/import', { urls: [FLIP(61), KASPI] });
    const [a, k] = r.json.rows.map((x: any) => x.item);
    expect((await curator.patch(`/catalog/${a.id}`, { status: 'rejected' })).status).toBe(200);
    const again = await curator.post('/catalog/import', { urls: [FLIP(61)] });
    expect(again.json.rows[0]).toMatchObject({ result: 'duplicate', item: { status: 'rejected' } });
    expect(again.json.rows[0].reason).toMatch(/отклонена/);
    expect(k.needsRecheck).toBe(true);
    expect((await curator.patch(`/catalog/${k.id}`, { status: 'approved', tags: ['coffee'] })).json).toMatchObject({ status: 'approved', needsRecheck: true });
    expect((await db.select().from(catalogItems).where(eq(catalogItems.id, k.id)))[0].needsRecheck).toBe(true);
  });

  async function loaded() {
    const e = await env();
    const r = await e.curator.post('/catalog/import', { urls: [FLIP(61), FLIP(62), FLIP(63)] });
    return { ...e, ids: r.json.rows.map((x: any) => x.item.id as string) };
  }

  it('очередь: pending по порядку загрузки, пагинация без потерь, счётчики', async () => {
    const { curator, ids } = await loaded();
    const p1 = await curator.get('/catalog/queue?limit=2');
    expect(p1.json.items.map((i: any) => i.id)).toEqual(ids.slice(0, 2));
    expect(p1.json.counts).toEqual({ pending: 3, approved: 0, rejected: 0 });
    // одобрили первую между страницами — вторая страница не теряет карточек
    expect((await curator.patch(`/catalog/${ids[0]}`, { status: 'approved' })).status).toBe(200);
    const p2 = await curator.get(`/catalog/queue?limit=2&cursor=${encodeURIComponent(p1.json.nextCursor)}`);
    expect(p2.json.items.map((i: any) => i.id)).toEqual([ids[2]]);
    expect(p2.json.nextCursor).toBeNull();
    expect((await curator.get('/catalog/queue?cursor=мусор')).status).toBe(400);
    expect((await curator.get('/catalog/queue?status=wat')).status).toBe(400);
    expect((await curator.get('/catalog/queue?status=approved')).json.items.map((i: any) => i.id)).toEqual([ids[0]]);
  });

  it('нельзя approved без названия и без корректных тегов; неизвестный тег — 400', async () => {
    const { curator, ids, db } = await loaded();
    await db.update(catalogItems).set({ tags: [] }).where(eq(catalogItems.id, ids[0]));
    const noTags = await curator.patch(`/catalog/${ids[0]}`, { status: 'approved' });
    expect(noTags.status).toBe(400);
    expect(noTags.json.error.message).toMatch(/тег/i);
    expect((await curator.patch(`/catalog/${ids[0]}`, { status: 'approved', tags: [] })).status).toBe(400);
    expect((await curator.patch(`/catalog/${ids[0]}`, { status: 'approved', tags: ['universal'] })).status).toBe(400);
    expect((await curator.patch(`/catalog/${ids[0]}`, { tags: ['coffee', 'выдумка'] })).status).toBe(400);
    expect((await curator.patch(`/catalog/${ids[0]}`, { title: '   ' })).status).toBe(400);
    expect((await curator.patch(`/catalog/${ids[0]}`, { imageUrl: 'http://x.kz/a.jpg' })).status).toBe(400);
    expect((await curator.patch(`/catalog/${ids[0]}`, { status: 'published' })).status).toBe(400);
    expect((await db.select().from(catalogItems).where(eq(catalogItems.id, ids[0])))[0].status).toBe('pending');
    // всё исправлено одним запросом — ок
    const ok = await curator.patch(`/catalog/${ids[0]}`, { title: ' Кофе для папы ', tags: ['Coffee', 'man', 'coffee'], price: 12000, status: 'approved' });
    expect(ok.status).toBe(200);
    expect(ok.json).toMatchObject({ title: 'Кофе для папы', tags: ['coffee', 'man'], price: 12000, budgetBand: '5to15k', status: 'approved', source: 'manual' });
    expect(ok.json.reviewedBy).toBeTruthy();
    expect((await curator.patch(`/catalog/${ids[1]}`, { status: 'rejected' })).json.status).toBe('rejected');
    expect((await curator.patch('/catalog/не-uuid', { status: 'approved' })).status).toBe(404);
    expect((await curator.patch('/catalog/00000000-0000-4000-8000-000000000000', { status: 'approved' })).status).toBe(404);
  });

  it('цена правится — корзина пересчитывается; цену можно убрать', async () => {
    const { curator, ids } = await loaded();
    expect((await curator.patch(`/catalog/${ids[0]}`, { price: 35000 })).json).toMatchObject({ budgetBand: 'over30k', currency: 'KZT' });
    expect((await curator.patch(`/catalog/${ids[0]}`, { price: 50, currency: 'USD' })).json).toMatchObject({ budgetBand: '15to30k' }); // 25 000 ₸
    expect((await curator.patch(`/catalog/${ids[0]}`, { price: 100, currency: 'USD' })).json).toMatchObject({ budgetBand: 'over30k' });
    expect((await curator.patch(`/catalog/${ids[0]}`, { price: null })).json).toMatchObject({ price: null, currency: null, budgetBand: null });
  });
});

describe('публичная выдача', () => {
  it('только approved; без служебных полей; pending, rejected и «разобрать позже» не видны', async () => {
    const { curator, user, db } = await env();
    const r = await curator.post('/catalog/import', { urls: [FLIP(71), FLIP(72), KASPI] });
    const [a, b] = r.json.rows;
    expect((await user.get('/catalog')).json.items).toEqual([]);
    await curator.patch(`/catalog/${a.item.id}`, { status: 'approved' });
    await curator.patch(`/catalog/${b.item.id}`, { status: 'rejected' });
    const pub = (await user.get('/catalog')).json;
    expect(pub.items.map((i: any) => i.id)).toEqual([a.item.id]);
    const it0 = pub.items[0];
    for (const hidden of ['status', 'reports', 'addedBy', 'reviewedBy', 'needsRecheck', 'source']) expect(it0).not.toHaveProperty(hidden);
    expect(it0).toMatchObject({ url: expect.any(String), title: expect.any(String), tags: expect.any(Array), matched: 0 });
    expect(db).toBeTruthy();
  });

  it('ранжирование: число совпавших тегов, затем свежесть; без совпадений не показываем', async () => {
    const { user, db } = await env();
    const old2 = await put(db, 1, ['coffee', 'man'], 6000);
    const new1 = await put(db, 5, ['coffee'], 6000);
    const mid1 = await put(db, 3, ['man', 'books'], 6000);
    const none = await put(db, 4, ['sport'], 6000);
    const r = await user.get('/catalog?tags=coffee,man');
    expect(r.json.items.map((i: any) => [i.id, i.matched])).toEqual([[old2.id, 2], [new1.id, 1], [mid1.id, 1]]);
    expect(r.json.items.map((i: any) => i.id)).not.toContain(none.id);
    // без тегов — все approved по свежести
    const all = await user.get('/catalog');
    expect(all.json.items.map((i: any) => i.id)).toEqual([new1.id, none.id, mid1.id, old2.id]);
    // неизвестный тег и корзина — 400
    expect((await user.get('/catalog?tags=выдумка')).status).toBe(400);
    expect((await user.get('/catalog?budget=дорого')).status).toBe(400);
  });

  it('фильтр по корзине бюджета, пагинация без повторов', async () => {
    const { user, db } = await env();
    for (let i = 1; i <= 7; i++) await put(db, i, ['games'], i <= 5 ? 3000 : 20000);
    await put(db, 8, ['games'], null);
    const cheap = await user.get('/catalog?budget=under5k&limit=100');
    expect(cheap.json.items).toHaveLength(6); // 5 дешёвых + карточка без цены (корзины нет — не отсеиваем, как и клиентский fitsBudget)
    const both = await user.get('/catalog?budget=under5k,15to30k&limit=100');
    expect(both.json.items).toHaveLength(8);
    expect((await user.get('/catalog?budget=over30k&limit=100')).json.items.map((i: any) => i.title)).toEqual(['Товар 8']);
    const seen: string[] = [];
    let cursor = '';
    for (let page = 0; page < 10; page++) {
      const r = await user.get(`/catalog?tags=games&limit=3${cursor ? `&cursor=${cursor}` : ''}`);
      expect(r.status).toBe(200);
      seen.push(...r.json.items.map((i: any) => i.id));
      if (!r.json.nextCursor) break;
      cursor = r.json.nextCursor;
    }
    expect(seen).toHaveLength(8);
    expect(new Set(seen).size).toBe(8);
    expect((await user.get('/catalog?cursor=-1')).status).toBe(400);
    expect((await user.get('/catalog?limit=1000')).json.items.length).toBeLessThanOrEqual(60);
  });
});

describe('жалобы', () => {
  it('одна на пользователя; на третьей карточка уходит с выдачи в pending; повторное одобрение сбрасывает счётчик', async () => {
    const { app, curator, user, db } = await env();
    const item = await put(db, 1, ['coffee'], 5000);
    const reporters = [user];
    for (const n of ['Р2', 'Р3']) {
      const c = new Client(app);
      await c.register(n);
      reporters.push(c);
    }
    await ageAccounts(db);
    const r1 = await reporters[0].post(`/catalog/${item.id}/report`);
    expect(r1.json).toEqual({ ok: true, already: false, hidden: false });
    // повтор того же пользователя не засчитывается
    const dup = await reporters[0].post(`/catalog/${item.id}/report`);
    expect(dup.json).toEqual({ ok: true, already: true, hidden: false });
    expect((await db.select().from(catalogItems).where(eq(catalogItems.id, item.id)))[0].reports).toBe(1);
    expect((await reporters[1].post(`/catalog/${item.id}/report`)).json.hidden).toBe(false);
    expect((await user.get('/catalog')).json.items).toHaveLength(1);
    const third = await reporters[2].post(`/catalog/${item.id}/report`);
    expect(third.json).toEqual({ ok: true, already: false, hidden: true });
    expect((await user.get('/catalog')).json.items).toHaveLength(0);
    const q = (await curator.get('/catalog/queue')).json.items[0];
    expect(q).toMatchObject({ id: item.id, status: 'pending', reports: 3 });
    // на снятую с выдачи карточку жаловаться нельзя (как на несуществующую)
    expect((await reporters[0].post(`/catalog/${item.id}/report`)).status).toBe(404);
    // куратор вернул карточку: счётчик с нуля, а строки жалоб остаются — те же аккаунты не снимут её снова (иммунитет)
    expect((await curator.patch(`/catalog/${item.id}`, { status: 'approved' })).json).toMatchObject({ status: 'approved', reports: 0 });
    expect(await db.select().from(catalogReports).where(eq(catalogReports.itemId, item.id))).toHaveLength(3);
    for (const r of reporters) expect((await r.post(`/catalog/${item.id}/report`)).json).toEqual({ ok: true, already: true, hidden: false });
    expect((await user.get('/catalog')).json.items).toHaveLength(1);
  });

  it('свежие аккаунты (моложе суток) записываются, но карточку с выдачи не снимают', async () => {
    const { app, user, db } = await env();
    const item = await put(db, 1, ['coffee'], 5000);
    const bots = [user];
    for (const n of ['Б2', 'Б3', 'Б4']) {
      const c = new Client(app);
      await c.register(n);
      bots.push(c);
    }
    for (const b of bots) expect((await b.post(`/catalog/${item.id}/report`)).json).toEqual({ ok: true, already: false, hidden: false });
    expect((await db.select().from(catalogItems).where(eq(catalogItems.id, item.id)))[0]).toMatchObject({ status: 'approved', reports: 0 });
    expect(await db.select().from(catalogReports)).toHaveLength(4);
    expect((await user.get('/catalog')).json.items).toHaveLength(1);
  });

  it('удаление аккаунта чистит его жалобы', async () => {
    const { user, db } = await env();
    const item = await put(db, 1, ['coffee'], 5000);
    await ageAccounts(db);
    await user.post(`/catalog/${item.id}/report`);
    expect(await db.select().from(catalogReports)).toHaveLength(1);
    expect((await user.del('/me')).status).toBe(204);
    expect(await db.select().from(catalogReports)).toHaveLength(0);
  });

  it('демо-аккаунт не становится куратором, даже если его id указан в CURATOR_USER_IDS', async () => {
    const { app, deps, db } = await env();
    const [demo] = await db.select().from(users).where(eq(users.isDemo, true));
    deps.env.CURATOR_USER_IDS = [demo.id];
    const c = new Client(app);
    expect((await c.post('/auth/mock-login', { userId: demo.id })).status).toBe(200);
    expect((await c.get('/me')).json.isCurator).toBe(false);
    expect((await c.post('/catalog/import', { urls: [FLIP(1)] })).status).toBe(403);
    expect((await c.get('/catalog/queue')).status).toBe(403);
  });

  it('жалобы на чужое: несуществующая, не uuid, не approved — 404; без входа — 401; лимит 20 в час', async () => {
    const { app, user, db } = await env();
    await ageAccounts(db);
    expect((await new Client(app).post('/catalog/00000000-0000-4000-8000-000000000000/report')).status).toBe(401);
    expect((await user.post('/catalog/00000000-0000-4000-8000-000000000000/report')).status).toBe(404);
    expect((await user.post('/catalog/abc/report')).status).toBe(404);
    const pend = await put(db, 1, ['coffee'], 5000, { status: 'pending' });
    expect((await user.post(`/catalog/${pend.id}/report`)).status).toBe(404);
    // два запроса уже потрачены лимитом (404 на несуществующую и на pending); ещё 18 — ок, 21-й — 429
    const item = await put(db, 2, ['coffee'], 5000);
    for (let i = 0; i < 18; i++) expect((await user.post(`/catalog/${item.id}/report`)).status).toBe(200);
    expect((await user.post(`/catalog/${item.id}/report`)).status).toBe(429);
  });
});

describe('миграция и совместимость', () => {
  beforeEach(() => void 0);
  it('url_hash уникален на уровне базы', async () => {
    const { db } = await env();
    await put(db, 1, ['coffee'], 1000, { urlHash: 'same' });
    await expect(put(db, 2, ['coffee'], 1000, { urlHash: 'same' })).rejects.toThrow();
  });
});
