import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { setup, makeGroup, Client } from './helpers';
import { applyGuardrails, parseAiJson } from '../src/server/ai/ideas';
import { fallbackIdeas } from '../src/server/ai/fallback';
import { parseProduct, isPrivateIp, safeFetchHtml } from '../src/server/routes/unfurl';

describe('ИИ-идеи подарка', () => {
  const answer = JSON.stringify({
    ideas: [
      { title: 'Тёплые носки', why: 'w', priceMin: 1000, priceMax: 3000, searchQuery: 'носки шерсть' },
      { title: 'Дорогие наушники', why: 'w', priceMin: 30000, priceMax: 60000, searchQuery: 'наушники' },
      { title: 'Настольная игра', why: 'w', priceMin: 5000, priceMax: 9000, searchQuery: 'настольная игра' },
    ],
  });

  it('гардрейлы: убирают дороже бюджета и из «что не дарить»', () => {
    const ideas = applyGuardrails(parseAiJson(answer).ideas, 10000, 'носки, кружки');
    expect(ideas.map((i) => i.title)).toEqual(['Настольная игра']);
  });

  it('парсер терпит текст вокруг JSON и отвергает мусор', () => {
    expect(parseAiJson('Вот ответ:\n' + answer + '\nУдачи!').ideas).toHaveLength(3);
    expect(() => parseAiJson('нет json')).toThrow();
  });

  it('фолбэк укладывается в бюджет и уважает «не дарить»', () => {
    const ideas = fallbackIdeas(5000, 'KZT', 'плед');
    expect(ideas.length).toBeGreaterThan(0);
    expect(ideas.every((i) => i.priceMax <= 5000)).toBe(true);
    expect(ideas.some((i) => /плед/i.test(i.title))).toBe(false);
  });

  it('эндпоинт: в модель не уходят имена; второй запрос — из кэша; ошибка модели — фолбэк', async () => {
    const prompts: string[] = [];
    let fail = false;
    const env = await setup({
      ai: {
        complete: async ({ user }) => {
          prompts.push(user);
          if (fail) throw new Error('down');
          return answer;
        },
      },
    });
    const { clients, group } = await makeGroup(env.app, ['Айгерим', 'Нурлан', 'Сабина', 'Олжас']);
    for (const c of clients) await c.post(`/groups/${group.id}/wishlist/items`, { title: 'Книга про горы' });
    await clients[0].post(`/groups/${group.id}/draw`);
    const r1 = await clients[0].post(`/groups/${group.id}/recipient/ideas`);
    expect(r1.json.source).toBe('ai');
    expect(r1.json.ideas.every((i: any) => i.priceMax <= 10000)).toBe(true);
    for (const n of ['Айгерим', 'Нурлан', 'Сабина', 'Олжас']) expect(prompts[0]).not.toContain(n);
    expect((await clients[0].post(`/groups/${group.id}/recipient/ideas`)).json.source).toBe('cache');

    await clients[1].put(`/groups/${group.id}/wishlist/meta`, { dontGift: 'игры', sizes: '' });
    await clients[2].put(`/groups/${group.id}/wishlist/meta`, { dontGift: 'игры', sizes: '' });
    await clients[3].put(`/groups/${group.id}/wishlist/meta`, { dontGift: 'игры', sizes: '' });
    await clients[0].put(`/groups/${group.id}/wishlist/meta`, { dontGift: 'игры', sizes: '' });
    fail = true;
    const r3 = await clients[1].post(`/groups/${group.id}/recipient/ideas`);
    expect(r3.json.source).toBe('fallback');
  });

  it('раунд атак №44: IP выбрал свой суточный лимит ИИ — подборка без ИИ, а общий потолок сайта не тратится', async () => {
    const { AI_PER_IP_DAY } = await import('../src/server/http');
    const { rateLimits } = await import('../src/server/db/schema');
    const { eq } = await import('drizzle-orm');
    let calls = 0;
    const env = await setup({ ai: { complete: async () => (calls++, answer) } });
    const { clients, group } = await makeGroup(env.app, ['А', 'Б', 'В']);
    for (const c of clients) await c.post(`/groups/${group.id}/wishlist/items`, { title: 'Книга про горы' });
    await clients[0].post(`/groups/${group.id}/draw`);
    await env.db.insert(rateLimits).values({ key: 'ai-ip:local', windowStart: new Date(), count: AI_PER_IP_DAY });
    const r = await clients[0].post(`/groups/${group.id}/recipient/ideas`);
    expect(r.status).toBe(200);
    expect(r.json.source).toBe('fallback');
    expect(calls).toBe(0);
    const [g] = await env.db.select().from(rateLimits).where(eq(rateLimits.key, 'ai:global'));
    expect(g?.count ?? 0).toBe(0);
  });

  it('раунд атак №44: разбор ссылок ограничен и по IP — новый гостевой аккаунт лимит не обходит', async () => {
    const { UNFURL_PER_IP_HOUR } = await import('../src/server/routes/unfurl');
    const { rateLimits } = await import('../src/server/db/schema');
    const env = await setup({ fetchPage: async () => { throw new Error('blocked'); } });
    const fresh = new Client(env.app);
    await fresh.register('Гость');
    await env.db.insert(rateLimits).values({ key: 'unfurl-ip:local', windowStart: new Date(), count: UNFURL_PER_IP_HOUR });
    expect((await fresh.post('/unfurl', { url: 'https://kaspi.kz/shop/p/apple-iphone-15-128gb-chernyi-113137790/' })).status).toBe(429);
  });

  it('без ключа — сразу фолбэк', async () => {
    const env = await setup();
    const { clients, group } = await makeGroup(env.app, ['А', 'Б', 'В']);
    await clients[0].post(`/groups/${group.id}/draw`);
    expect((await clients[0].post(`/groups/${group.id}/recipient/ideas`)).json.source).toBe('fallback');
  });
});

describe('карточка товара по ссылке', () => {
  it('JSON-LD Product', () => {
    const html = `<html><head><script type="application/ld+json">{"@context":"https://schema.org","@type":"Product","name":"Термос Stanley 1 л","image":["/img/t.jpg"],"offers":{"@type":"Offer","price":"24990","priceCurrency":"KZT"}}</script></head></html>`;
    expect(parseProduct(html, 'https://shop.kz/p/1')).toEqual({
      title: 'Термос Stanley 1 л', imageUrl: 'https://shop.kz/img/t.jpg', price: 24990, currency: 'KZT', partial: false,
    });
  });

  it('OpenGraph и <title> как запасные варианты', () => {
    const og = `<meta property="og:title" content="Плед &amp; подушка"><meta property="og:image" content="https://cdn.x/p.png"><meta property="product:price:amount" content="7 500">`;
    expect(parseProduct(og, 'https://x.kz')).toMatchObject({ title: 'Плед & подушка', imageUrl: 'https://cdn.x/p.png', price: 7500 });
    expect(parseProduct('<title>Просто страница</title>', 'https://x.kz').title).toBe('Просто страница');
  });

  it('javascript: в картинке отбрасывается', () => {
    expect(parseProduct(`<meta property="og:image" content="javascript:alert(1)">`, 'https://x.kz').imageUrl).toBeNull();
  });

  it('SSRF: приватные адреса и localhost запрещены', async () => {
    for (const ip of ['127.0.0.1', '10.0.0.5', '192.168.1.1', '172.16.0.1', '169.254.169.254', '100.64.0.1', '::1', 'fd00::1', '::ffff:127.0.0.1', '::ffff:7f00:1', '::ffff:a9fe:a9fe', 'fec0::1', 'febf::1']) {
      expect(isPrivateIp(ip), ip).toBe(true);
    }
    expect(isPrivateIp('8.8.8.8')).toBe(false);
    for (const u of ['http://127.0.0.1/', 'http://169.254.169.254/latest/meta-data', 'http://localhost:8787/api/health', 'http://[::1]/']) {
      await expect(safeFetchHtml(u), u).rejects.toThrow();
    }
  });

  it('прокси картинок: только с входом, приватные адреса и не-http — отказ', async () => {
    const env = await setup();
    const { clients } = await makeGroup(env.app, ['А', 'Б', 'В']);
    expect((await new Client(env.app).get(`/img?u=${encodeURIComponent('https://example.com/a.png')}`)).status).toBe(401);
    expect((await clients[0].get(`/img?u=${encodeURIComponent('javascript:alert(1)')}`)).status).toBe(400);
    for (const u of ['http://127.0.0.1/a.png', 'http://[::ffff:7f00:1]/a.png', 'http://169.254.169.254/x']) {
      expect((await clients[0].get(`/img?u=${encodeURIComponent(u)}`)).status, u).toBe(404);
    }
  });

  it('раунд атак №43: прокси картинок держит суточный бюджет трафика на IP и на весь сайт — сверх него 429 до похода в сеть', async () => {
    const { IMG_KB_PER_IP_DAY, IMG_KB_GLOBAL_DAY } = await import('../src/server/routes/unfurl');
    const { rateLimits } = await import('../src/server/db/schema');
    const env = await setup();
    const { clients } = await makeGroup(env.app, ['А', 'Б', 'В']);
    const img = (c: Client) => c.get(`/img?u=${encodeURIComponent('https://example.com/a.png')}`);
    // IP выбрал бюджет: новый гостевой аккаунт с того же IP его не обходит
    await env.db.insert(rateLimits).values({ key: 'img-kb:local', windowStart: new Date(), count: IMG_KB_PER_IP_DAY + 1 });
    expect((await img(clients[0])).status).toBe(429);
    const fresh = new Client(env.app);
    await fresh.register('Новый гость');
    expect((await img(fresh)).status).toBe(429);
    // общий бюджет сайта
    const env2 = await setup();
    const g2 = await makeGroup(env2.app, ['Г', 'Д', 'Е']);
    await env2.db.insert(rateLimits).values({ key: 'img-kb:global', windowStart: new Date(), count: IMG_KB_GLOBAL_DAY + 1 });
    expect((await img(g2.clients[0])).status).toBe(429);
    // бюджет не тронут — запрос идёт дальше (приватный адрес: обычный 404 от защиты SSRF)
    const env3 = await setup();
    const g3 = await makeGroup(env3.app, ['Ж', 'З', 'И']);
    expect((await g3.clients[0].get(`/img?u=${encodeURIComponent('http://127.0.0.1/a.png')}`)).status).toBe(404);
  });

  it('магазин заблокировал запрос: название берём из адреса, без слага — 422', async () => {
    const env = await setup({ fetchPage: async () => { throw new Error('blocked'); } });
    const { clients } = await makeGroup(env.app, ['А', 'Б', 'В']);
    const r = await clients[0].post('/unfurl', { url: 'https://kaspi.kz/shop/p/apple-iphone-15-128gb-chernyi-113137790/' });
    expect(r.json).toEqual({ title: 'Apple iPhone 15 128GB черный', imageUrl: null, price: null, currency: null, partial: true, store: 'kaspi', source: 'url' });
    expect((await clients[0].post('/unfurl', { url: 'https://www.wildberries.ru/catalog/12345/detail.aspx' })).status).toBe(422);
  });
});

describe('инварианты кода', () => {
  it('таблицу пар (assignments) импортируют только draw/, pairs/, account/, notify/, db/', () => {
    const root = join(__dirname, '..', 'src', 'server');
    const allowed = ['draw/', 'pairs/', 'account/', 'notify/', 'db/'];
    const walk = (d: string): string[] =>
      readdirSync(d).flatMap((f) => (statSync(join(d, f)).isDirectory() ? walk(join(d, f)) : [join(d, f)]));
    const offenders = walk(root)
      .filter((f) => f.endsWith('.ts'))
      .filter((f) => /\bassignments\b/.test(readFileSync(f, 'utf8').split('\n').filter((l) => l.includes('import')).join('\n')))
      .map((f) => relative(root, f))
      .filter((f) => !allowed.some((a) => f.startsWith(a)));
    expect(offenders).toEqual([]);
  });

  it('в репозитории нет секретов (.env не в git, ключи не в коде)', () => {
    const gi = readFileSync(join(__dirname, '..', '.gitignore'), 'utf8');
    expect(gi).toMatch(/^\.env$/m);
    const src = join(__dirname, '..', 'src');
    const walk = (d: string): string[] =>
      readdirSync(d).flatMap((f) => (statSync(join(d, f)).isDirectory() ? walk(join(d, f)) : [join(d, f)]));
    for (const f of walk(src)) {
      const text = readFileSync(f, 'utf8');
      expect(text, f).not.toMatch(/sk-or-v1-[a-z0-9]{20,}|sk-ant-[a-z0-9-]{20,}|\d{8,10}:[A-Za-z0-9_-]{35}/);
    }
  });
});

describe('текст «Поделиться» из магазина', () => {
  it('достаём ссылку, название и цену', async () => {
    const { parseShareText } = await import('../src/shared/share');
    expect(parseShareText('Смартфон Apple iPhone 15 128Gb черный 386 981 ₸ https://kaspi.kz/shop/p/x-113137790/?ref=share')).toEqual({
      url: 'https://kaspi.kz/shop/p/x-113137790/?ref=share', title: 'Смартфон Apple iPhone 15 128Gb черный', price: 386981, currency: 'KZT',
    });
    expect(parseShareText('Посмотрите: Термос Stanley 1 л на Ozon https://ozon.ru/t/abc.')).toEqual({
      url: 'https://ozon.ru/t/abc', title: 'Термос Stanley 1 л', price: null, currency: null,
    });
    expect(parseShareText('https://kaspi.kz/shop/p/x/')?.title).toBeNull();
    expect(parseShareText('без ссылки')).toBeNull();
  });

  it('html-сущности в названии раскодируются', async () => {
    const { parseProduct } = await import('../src/server/routes/unfurl');
    const html = `<script type="application/ld+json">{"@type":"Product","name":"iPhone 15 NanoSIM&#43;eSIM"}</script>`;
    expect(parseProduct(html, 'https://kaspi.kz/').title).toBe('iPhone 15 NanoSIM+eSIM');
  });
});

describe('ИИ-идеи: раунд атак №21', () => {
  it('имена участников из комментария вишлиста не уходят в модель', async () => {
    const prompts: string[] = [];
    const env = await setup({ ai: { complete: async ({ user }) => (prompts.push(user), JSON.stringify({ ideas: [{ title: 'Книга', why: 'для чтения', priceMin: 3000, priceMax: 5000 }] })) } });
    const { clients, group } = await makeGroup(env.app, ['Айгерим', 'Нурлан', 'Сабина']);
    for (const c of clients) await c.post(`/groups/${group.id}/wishlist/items`, { title: 'Книга', comment: 'Меня зовут Айгерим, мой Санта Нурлан, привет Сабина' });
    for (const c of clients) await c.put(`/groups/${group.id}/wishlist/meta`, { dontGift: 'не дарите то же, что Сабина', sizes: '' });
    await clients[0].post(`/groups/${group.id}/draw`);
    expect((await clients[0].post(`/groups/${group.id}/recipient/ideas`)).json.source).toBe('ai');
    for (const n of ['Айгерим', 'Нурлан', 'Сабина']) expect(prompts[0]).not.toContain(n);
  });

  it('ответ модели: длинные поля обрезаются, лишние идеи отрезаются, а не выбрасывают весь ответ', async () => {
    const long = 'Я'.repeat(5000);
    const ideas = Array.from({ length: 9 }, (_, i) => ({ title: `${long}${i}`, why: long, priceMin: 1000, priceMax: 2000, searchQuery: long }));
    const env = await setup({ ai: { complete: async () => JSON.stringify({ ideas }) } });
    const { clients, group } = await makeGroup(env.app, ['А', 'Б', 'В']);
    await clients[0].post(`/groups/${group.id}/draw`);
    const r = (await clients[0].post(`/groups/${group.id}/recipient/ideas`)).json;
    expect(r.source).toBe('ai');
    expect(r.ideas.length).toBeLessThanOrEqual(8);
    for (const i of r.ideas) {
      expect(i.title.length).toBeLessThanOrEqual(80);
      expect(i.why.length).toBeLessThanOrEqual(160);
      expect(i.searchQuery.length).toBeLessThanOrEqual(120);
    }
  });
});

describe('подборка без ИИ по интересам (перенос у второй команды)', () => {
  it('по вишлисту — идеи из своей категории под бюджет, без вишлиста — универсальные; «не дарить» соблюдается', async () => {
    const { fallbackIdeas } = await import('../src/server/ai/fallback');
    const w = (titles: string[]) => ({ items: titles.map((title) => ({ title, comment: null })) as any, interestDetails: {} });
    const guitar = fallbackIdeas(10000, 'KZT', '', w(['Гитара Yamaha', 'Медиаторы']));
    expect(guitar).toHaveLength(4);
    expect(guitar[0].title).not.toBe('Набор хорошего чая или кофе');
    expect(guitar.every((i) => i.priceMax <= 10000)).toBe(true);
    const book = fallbackIdeas(10000, 'KZT', '', w(['Книга «Мастер и Маргарита»']));
    expect(book.slice(0, 2).some((i) => /книг|чтени/i.test(i.title))).toBe(true);
    expect(book.some((i) => /кофе в зёрнах|кофемолк/i.test(i.title))).toBe(false);
    const none = fallbackIdeas(10000, 'KZT', '', w([]));
    expect(none.map((i) => i.title)).toEqual(fallbackIdeas(10000, 'KZT', ''). map((i) => i.title));
    const banned = fallbackIdeas(10000, 'KZT', 'кофе', w(['Зерновой кофе', 'Кофемолка']));
    expect(banned.some((i) => /кофе/i.test(i.title))).toBe(false);
  });

  it('эндпоинт без ключа отдаёт подборку по вишлисту получателя', async () => {
    const env = await setup();
    const { clients, group } = await makeGroup(env.app, ['А', 'Б', 'В']);
    for (const c of clients) await c.post(`/groups/${group.id}/wishlist/items`, { title: 'Коврик для йоги' });
    await clients[0].post(`/groups/${group.id}/draw`);
    const r = (await clients[0].post(`/groups/${group.id}/recipient/ideas`)).json;
    expect(r.source).toBe('fallback');
    expect(r.ideas[0].title).not.toBe('Набор хорошего чая или кофе');
  });
});
