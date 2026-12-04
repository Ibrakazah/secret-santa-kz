import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { setup, Client } from './helpers';
import { normalizeUrl, relayTuning, touchHeartbeat } from '../src/server/market/relay';
import { relayJobs, productCache } from '../src/server/db/schema';

const TOKEN = 'relay-test-token';
const KASPI = 'https://kaspi.kz/shop/p/apple-iphone-15-128gb-chernyi-113137790/';
const GOOD = { title: 'Смартфон Apple iPhone 15 128Gb', price: 386887, currency: 'KZT', imageUrl: 'https://resources.cdn-kaspi.kz/a.jpg', store: 'kaspi', source: 'relay' };
// магазин не отдал страницу американскому IP — остаётся только название из адреса
const blocked = async () => {
  throw new Error('status 403');
};

async function env() {
  const t = await setup({ env: { RELAY_TOKEN: TOKEN }, fetchPage: blocked });
  const user = new Client(t.app);
  await user.register('Алия');
  const agent = (path: string, body?: unknown, token = TOKEN) =>
    t.app.request('/api/relay' + path, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
      body: JSON.stringify(body ?? {}),
    });
  return { ...t, user, agent };
}

describe('ретранслятор парсера', () => {
  const saved = { ...relayTuning };
  beforeEach(() => Object.assign(relayTuning, { waitMs: 3000, stepMs: 50, claimHoldMs: 600, claimStepMs: 50 }));
  afterEach(() => Object.assign(relayTuning, saved));

  it('без RELAY_TOKEN в env эндпоинты отвечают 404, с неверным токеном — 401', async () => {
    const off = await setup();
    const r0 = await off.app.request('/api/relay/claim', { method: 'POST', headers: { authorization: `Bearer ${TOKEN}` } });
    expect(r0.status).toBe(404);
    const { agent } = await env();
    expect((await agent('/claim', {}, 'wrong')).status).toBe(401);
    const noHeader = (await env()).app.request('/api/relay/push', { method: 'POST', body: '{}' });
    expect((await noHeader).status).toBe(401);
  });

  it('цикл: пользователь просит карточку, агент забирает задание и возвращает результат', async () => {
    const { user, agent, db, settle } = await env();
    await touchHeartbeat(db, new Date());
    const pending = user.post('/unfurl', { url: KASPI });
    // «агент»: опрашивает очередь, пока не получит задание
    let job: any = null;
    for (let i = 0; i < 40 && !job; i++) {
      const r = await agent('/claim');
      if (r.status === 200) job = await r.json();
    }
    expect(job.url).toBe(KASPI);
    expect((await agent('/result', { id: job.id, result: GOOD })).status).toBe(200);
    const res = await pending;
    expect(res.status).toBe(200);
    expect(res.json).toMatchObject({ title: GOOD.title, price: 386887, currency: 'KZT', partial: false, source: 'relay', store: 'kaspi' });
    // повторный запрос с utm-мусором и фрагментом — из кеша, без агента
    const again = await user.post('/unfurl', { url: KASPI + '?utm_source=tg&utm_medium=x#reviews' });
    expect(again.json.source).toBe('relay');
    expect(await db.select().from(productCache)).toHaveLength(1);
    await settle();
  });

  it('claim без заданий отдаёт 204', async () => {
    const { agent } = await env();
    expect((await agent('/claim')).status).toBe(204);
  }, 15000);

  it('мусорный результат отклоняется, задание проваливается', async () => {
    const { agent, db } = await env();
    const bad: Record<string, unknown>[] = [
      { ...GOOD, title: 'x'.repeat(121) },
      { ...GOOD, price: '386887' },
      { ...GOOD, price: -5 },
      { ...GOOD, currency: 'BTC' },
      { ...GOOD, imageUrl: 'http://cdn.example/a.jpg' },
      { ...GOOD, imageUrl: 'javascript:alert(1)' },
      { ...GOOD, priceNote: 'y'.repeat(121) },
      { ...GOOD, store: 5 },
      { price: 1 },
    ];
    for (const result of bad) {
      await db.insert(relayJobs).values({ url: KASPI + `?n=${Math.random()}` });
      const claimed = await (await agent('/claim')).json();
      const r = await agent('/result', { id: claimed.id, result });
      expect(r.status, JSON.stringify(result)).toBe(400);
    }
    const jobs = await db.select().from(relayJobs);
    expect(jobs.every((j) => j.status === 'failed')).toBe(true);
    expect(await db.select().from(productCache)).toHaveLength(0);
    // ошибка агента тоже закрывает задание
    await db.insert(relayJobs).values({ url: KASPI });
    const j = await (await agent('/claim')).json();
    expect((await agent('/result', { id: j.id, error: 'магазин ответил 403' })).status).toBe(200);
    expect((await agent('/result', { id: 'не-uuid', error: 'x' })).status).toBe(400);
  }, 15000);

  it('push кладёт карточки в кеш и отвергает не-магазинные хосты и не-https', async () => {
    const { agent, user, db } = await env();
    const ok = await agent('/push', { items: [{ url: KASPI + '#x', result: GOOD }] });
    expect(ok.status).toBe(200);
    for (const url of ['https://evil.example.com/p/1', 'http://kaspi.kz/shop/p/x-1/', 'https://kaspi.kz.evil.com/shop/p/x-1/', 'ftp://kaspi.kz/x']) {
      expect((await agent('/push', { items: [{ url, result: GOOD }] })).status, url).toBe(400);
    }
    expect((await agent('/push', { items: [] })).status).toBe(400);
    expect((await agent('/push', { items: [{ url: KASPI, result: { ...GOOD, price: 'дорого' } }] })).status).toBe(400);
    expect(await db.select().from(productCache)).toHaveLength(1);
    // кеш работает и без живого агента
    expect((await user.post('/unfurl', { url: KASPI })).json).toMatchObject({ source: 'relay', price: 386887 });
  });

  it('лимит размера тела', async () => {
    const { agent } = await env();
    const big = { items: [{ url: KASPI, result: { ...GOOD, priceNote: 'z'.repeat(500_000) } }] };
    expect((await agent('/push', big)).status).toBe(413);
  });

  it('кеш просрочен через 24 часа', async () => {
    let t = new Date('2026-12-01T10:00:00Z');
    const e = await setup({ env: { RELAY_TOKEN: TOKEN }, fetchPage: blocked, now: () => t });
    const user = new Client(e.app);
    await user.register('Алия');
    await e.app.request('/api/relay/push', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${TOKEN}` },
      body: JSON.stringify({ items: [{ url: KASPI, result: GOOD }] }),
    });
    t = new Date(t.getTime() + 23 * 3600_000);
    expect((await user.post('/unfurl', { url: KASPI })).json.source).toBe('relay');
    t = new Date(t.getTime() + 2 * 3600_000);
    expect((await user.post('/unfurl', { url: KASPI })).json.source).toBe('url');
  });

  it('мёртвый агент: сразу название из адреса, задание не создаётся', async () => {
    const { user, db } = await env();
    const res = await user.post('/unfurl', { url: KASPI });
    expect(res.json).toMatchObject({ source: 'url', partial: true, store: 'kaspi' });
    expect(await db.select().from(relayJobs)).toHaveLength(0);
    // сердце агента остановилось давно — тоже мёртв
    await touchHeartbeat(db, new Date(Date.now() - 60_000));
    expect((await user.post('/unfurl', { url: KASPI })).json.source).toBe('url');
  });

  it('живой, но молчащий агент: через таймаут запасной результат, задание остаётся', async () => {
    Object.assign(relayTuning, { waitMs: 300, stepMs: 50 });
    const { user, db, agent } = await env();
    await touchHeartbeat(db, new Date());
    const res = await user.post('/unfurl', { url: KASPI });
    expect(res.json).toMatchObject({ source: 'url', partial: true });
    const jobs = await db.select().from(relayJobs);
    expect(jobs).toHaveLength(1);
    // агент всё-таки ответил позже — результат лёг в кеш для следующего раза
    const job = await (await agent('/claim')).json();
    await agent('/result', { id: job.id, result: GOOD });
    expect((await user.post('/unfurl', { url: KASPI })).json.source).toBe('relay');
  });

  it('агент вернул ошибку — пользователь сразу получает запасной результат', async () => {
    const { user, db, agent } = await env();
    await touchHeartbeat(db, new Date());
    const pending = user.post('/unfurl', { url: KASPI });
    let job: any = null;
    for (let i = 0; i < 40 && !job; i++) {
      const r = await agent('/claim');
      if (r.status === 200) job = await r.json();
    }
    await agent('/result', { id: job.id, error: 'магазин ответил 403' });
    const res = await pending;
    expect(res.json).toMatchObject({ source: 'url', partial: true });
  });

  it('не-магазинные хосты и Wildberries в ретранслятор не попадают', async () => {
    const { user, db } = await env();
    await touchHeartbeat(db, new Date());
    const wb = await user.post('/unfurl', { url: 'https://www.wildberries.ru/catalog/krasivaya-lampa-nastolnaya/detail.aspx' });
    const other = await user.post('/unfurl', { url: 'https://shop.example.com/catalog/krasivaya-lampa-nastolnaya' });
    expect(wb.json.source).toBe('url');
    expect(other.json.source).toBe('url');
    expect(await db.select().from(relayJobs)).toHaveLength(0);
  });

  it('normalizeUrl: убирает utm и фрагмент, сохраняет значимые параметры', () => {
    expect(normalizeUrl('https://www.ozon.ru/product/x-1/?utm_source=a&c=7&fbclid=z#r')).toBe('https://www.ozon.ru/product/x-1?c=7');
    expect(normalizeUrl('https://www.ozon.ru/product/x-1/?b=2&a=1')).toBe('https://www.ozon.ru/product/x-1?a=1&b=2');
  });

  it('normalizeUrl: Kaspi — без query и с одинаковым слэшем', () => {
    expect(normalizeUrl(KASPI + '?c=750000000')).toBe(KASPI);
    expect(normalizeUrl(KASPI.slice(0, -1))).toBe(KASPI);
    expect(normalizeUrl(KASPI + '?q=1&utm_source=a#r')).toBe(KASPI);
  });

  it('Kaspi: агенту выдаются только карточки /shop/p/', async () => {
    const { user, db } = await env();
    await touchHeartbeat(db, new Date());
    relayTuning.waitMs = 100;
    await user.post('/unfurl', { url: 'https://kaspi.kz/shop/search/?text=iphone-15-pro' });
    expect(await db.select().from(relayJobs)).toHaveLength(0);
  });

  it('лимит заданий на пользователя: чужая ссылка не стоит за потоком одного', async () => {
    const e = await env();
    await touchHeartbeat(e.db, new Date());
    relayTuning.waitMs = 100;
    for (let i = 0; i < 6; i++) await e.user.post('/unfurl', { url: `https://kaspi.kz/shop/p/flood-item-${i}-100000${i}/` });
    expect(await e.db.select().from(relayJobs)).toHaveLength(2);
    const b = new Client(e.app);
    await b.register('Борис');
    await b.post('/unfurl', { url: KASPI });
    expect(await e.db.select().from(relayJobs)).toHaveLength(3);
  });

  it('ссылка без слага: кеш отдаётся, а не 422', async () => {
    const { user, db } = await env();
    const url = 'https://www.ozon.ru/product/1234567890/';
    const miss = await user.post('/unfurl', { url });
    expect(miss.status).toBe(422);
    const { putCache } = await import('../src/server/market/relay');
    await putCache(db, url, { title: 'Товар', price: 5, currency: 'RUB', imageUrl: null }, new Date());
    const hit = await user.post('/unfurl', { url });
    expect(hit.status).toBe(200);
    expect(hit.json).toMatchObject({ title: 'Товар', source: 'relay' });
  });

  it('общий бюджет /unfurl: после медленного прямого разбора агента ждём лишь остаток', async () => {
    const slow = async () => {
      await new Promise((r) => setTimeout(r, 400));
      throw new Error('timeout');
    };
    const t = await setup({ env: { RELAY_TOKEN: TOKEN }, fetchPage: slow });
    const user = new Client(t.app);
    await user.register('Алия');
    await touchHeartbeat(t.db, new Date());
    relayTuning.waitMs = 60_000;
    // бюджет 1,2 с, прямой разбор съел 0,4 с: остаётся < 1 с — агента не ждём, задание лишь ставим в очередь
    relayTuning.budgetMs = 1200;
    const started = Date.now();
    const r = await user.post('/unfurl', { url: KASPI });
    expect(r.json.source).toBe('url');
    expect(Date.now() - started).toBeLessThan(2500);
    expect(await t.db.select().from(relayJobs)).toHaveLength(1);
  }, 15000);
});
