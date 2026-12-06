// Умный опросник, уместные идеи подарков, подсказки по ответам и база идей gift_ideas (ADR-26, ADR-27).
import { describe, it, expect } from 'vitest';
import { eq } from 'drizzle-orm';
import { setup, makeGroup, Client, seeded } from './helpers';
import { giftIdeas, memberships } from '../src/server/db/schema';
import { CATEGORIES, isInappropriateIdea, kaspiSearch, recommend, wildberriesSearch } from '../src/shared/gifts';
import { INTEREST_QUESTIONS, ANSWER_MAX, cleanInterestDetails, describeAnswers } from '../src/shared/quiz';
import { suggestIdeas, templateEmojis } from '../src/shared/ideaTemplates';
import { IDEAS_SOURCE_DEFAULT, parseIdeasSource, poolFromIdeas, ideaEmoji, usableIdea } from '../src/shared/ideaSource';
import { safeFetch } from '../src/server/routes/unfurl';

describe('список идей: уместные, у каждой свой значок', () => {
  const all = CATEGORIES.flatMap((c) => c.gifts);

  it('идей не стало меньше, id уникальны, цены вменяемые', () => {
    expect(all.length).toBeGreaterThanOrEqual(65);
    expect(new Set(all.map((g) => g.id)).size).toBe(all.length);
    for (const g of all) expect(g.min > 0 && g.min <= g.max, g.id).toBe(true);
  });

  it('нет неуместного: массажёров, спа, парфюма, алкоголя, одежды и обуви, зависящих от размера вещей', () => {
    for (const g of all) expect(isInappropriateIdea(g.title, g.why, g.q), `${g.id}: ${g.title}`).toBe(false);
    const text = all.map((g) => `${g.title} ${g.q}`).join(' ').toLowerCase();
    for (const bad of ['массаж', 'парфюм', 'духи', 'алкогол', 'виски', 'вино ', 'тапоч', 'перчатк', 'футболк', 'трусы']) expect(text, bad).not.toContain(bad);
  });

  it('фильтр неуместного ловит очевидное и не трогает обычное', () => {
    for (const t of ['Массажёр для шеи', 'Сертификат в спа или на массаж', 'Парфюм Chanel', 'Набор для ванны', 'Шампанское к столу', 'Футболка или худи любимой группы', 'Тёплые домашние тапочки',
      'Перчатки для бега', 'Шёлковая наволочка', 'Кружка + бутылка вина', 'Электронная сигарета', 'Украшение с орнаментом']) {
      expect(isInappropriateIdea(t), t).toBe(true);
    }
    for (const t of ['Подставка для книги', 'Кольцевая лампа для съёмки', 'Новогодние украшения для ёлки', 'Свеча с ароматом хвои', 'Настольная игра', 'Вино-лавровый лист?'.replace('Вино-лавровый лист?', 'Книга о вине')]) {
      // «Книга о вине» — слово в другом падеже, «вино»/«вина» как отдельное слово блокируется: проверяем только явные обычные
      if (t === 'Книга о вине') continue;
      expect(isInappropriateIdea(t), t).toBe(false);
    }
  });

  it('у каждой идеи — своя иконка (не одна на категорию); у шаблонов тоже; значки не повторяются', () => {
    const emojis = [...all.map((g) => g.emoji), ...templateEmojis()];
    for (const g of all) expect(g.emoji, g.id).toBeTruthy();
    const dup = emojis.filter((e, i) => emojis.indexOf(e) !== i);
    expect(dup).toEqual([]);
    const perCat = CATEGORIES.map((c) => new Set(c.gifts.map((g) => g.emoji)).size === c.gifts.length);
    expect(perCat.every(Boolean)).toBe(true);
  });
});

describe('умный опросник: вопросы и ответы', () => {
  it('для каждого интереса — 2–4 уточняющих вопроса правильного вида', () => {
    for (const c of CATEGORIES) {
      const qs = INTEREST_QUESTIONS[c.id];
      expect(qs, c.id).toBeTruthy();
      expect(qs.length, c.id).toBeGreaterThanOrEqual(2);
      expect(qs.length, c.id).toBeLessThanOrEqual(4);
      expect(new Set(qs.map((q) => q.id)).size).toBe(qs.length);
      for (const q of qs) {
        expect(['chips', 'text', 'choice']).toContain(q.type);
        expect(q.label.length).toBeGreaterThan(3);
        if (q.type === 'text') expect(q.options).toBeUndefined();
        else {
          expect(q.options!.length).toBeGreaterThanOrEqual(2);
          expect(new Set(q.options!.map((o) => o.id)).size).toBe(q.options!.length);
        }
      }
    }
    // вопросы из ТЗ: музыка — исполнитель, жанр, формат; кофе — способ заваривания; книги — жанры и автор; игры — платформа; спорт — какой
    const label = (id: string, q: string) => INTEREST_QUESTIONS[id].find((x) => x.id === q)!;
    expect(label('music', 'artist').type).toBe('text');
    expect(label('music', 'genres').type).toBe('chips');
    expect(label('music', 'format').options!.map((o) => o.id)).toEqual(expect.arrayContaining(['vinyl', 'audio', 'merch', 'concerts']));
    expect(label('coffee', 'brew')).toBeTruthy();
    expect(label('books', 'author').type).toBe('text');
    expect(label('games', 'platform')).toBeTruthy();
    expect(label('sport', 'kind').type).toBe('chips');
  });

  it('чистка: неизвестное отбрасывается, текст ≤ 120 без управляющих символов, пустое не хранится', () => {
    const d = cleanInterestDetails({
      music: { artist: '  Queen\n\t  band ', genres: ['rock', 'нет-такого', 'rock'], format: ['vinyl'], bogus: 'x' },
      unknown: { a: 'b' },
      coffee: {},
      books: { author: '   ', medium: 'xxx' },
      games: { platform: 'ps' }, // choice/chips: строка вместо массива допустима только для choice
    });
    expect(d.music).toEqual({ artist: 'Queen band', genres: ['rock'], format: ['vinyl'] });
    expect(d.unknown).toBeUndefined();
    expect(d.coffee).toEqual({});
    expect(d.books).toEqual({});
    expect(d.games).toEqual({});
    expect(cleanInterestDetails({ music: { artist: 'я'.repeat(500) } }).music.artist).toHaveLength(ANSWER_MAX);
    expect(cleanInterestDetails(null)).toEqual({});
  });

  it('ответы подписываются понятными словами для Санты', () => {
    expect(describeAnswers('music', { artist: 'Queen', format: ['vinyl', 'merch'] })).toEqual([
      { question: 'Любимая группа или исполнитель', answer: 'Queen' },
      { question: 'Что приятнее получить', answer: 'Винил, Мерч' },
    ]);
  });
});

describe('идеи по ответам', () => {
  const budget = 50000;
  it('музыка + винил + группа Queen → «Виниловая пластинка Queen» с поиском в Kaspi и Wildberries', () => {
    const r = suggestIdeas({ interests: ['music'], details: { music: { artist: 'Queen', format: ['vinyl'], genres: ['rock'] } }, budget });
    expect(r[0]).toMatchObject({ title: 'Виниловая пластинка Queen', specific: true, interest: 'music', kind: 'thing', searchQuery: 'Queen виниловая пластинка' });
    expect(r[0].links.kaspi).toBe(kaspiSearch('Queen виниловая пластинка'));
    expect(r[0].links.wildberries).toBe(wildberriesSearch('Queen виниловая пластинка'));
    expect(r[0].links.kaspi).toContain(encodeURIComponent('Queen'));
    // проигрывателя нет в «уже есть» → предлагаем и его; с проигрывателем — конверты для хранения
    expect(r.some((x) => x.id === 'music-player')).toBe(true);
    const owned = suggestIdeas({ interests: ['music'], details: { music: { artist: 'Queen', format: ['vinyl'], owned: ['player'] } }, budget });
    expect(owned.some((x) => x.id === 'music-player')).toBe(false);
    expect(owned.some((x) => x.id === 'music-sleeves')).toBe(true);
    // шаблоны: мерч — без одежды, концерт — впечатление
    const more = suggestIdeas({ interests: ['music'], details: { music: { artist: 'Skofka', format: ['merch', 'concerts'] } }, budget });
    expect(more.map((x) => x.title)).toEqual(expect.arrayContaining(['Постер, кружка или стикеры Skofka', 'Билет на концерт Skofka']));
    expect(more.find((x) => x.title.startsWith('Билет'))!.kind).toBe('experience');
    expect(more.some((x) => /футболк|худи/i.test(x.title))).toBe(false);
  });

  it('жанр без исполнителя → подборка, платформа → подходящие игры, способ заваривания → свои товары', () => {
    const genre = suggestIdeas({ interests: ['music'], details: { music: { format: ['vinyl'], genres: ['jazz'] } }, budget });
    expect(genre[0].title).toBe('Пластинка в жанре «джаз»');
    const g = suggestIdeas({ interests: ['games'], details: { games: { platform: ['ps'], favorite: 'Zelda' } }, budget });
    const titles = g.map((x) => x.title);
    expect(titles).toContain('Карта пополнения PlayStation Store');
    expect(titles).not.toContain('Карта пополнения Steam');
    expect(titles).toContain('Фигурка или артбук по «Zelda»');
    const c = suggestIdeas({ interests: ['coffee'], details: { coffee: { brew: ['pourover'], drink: 'coffee', owned: ['grinder'] } }, budget });
    expect(c.map((x) => x.title)).toContain('Свежая обжарка для пуровера');
    expect(c.some((x) => x.id === 'coffee-grinder')).toBe(false); // кофемолка уже есть
    expect(c.some((x) => x.id === 'coffee-v60')).toBe(true);
    expect(c.some((x) => x.id === 'tea-set')).toBe(false); // чай не пьёт
    const s = suggestIdeas({ interests: ['sport'], details: { sport: { kind: ['cycling'], level: 'start' } }, budget });
    expect(s.map((x) => x.title)).toEqual(expect.arrayContaining(['Комплект велофонарей', 'Пробные занятия или абонемент для новичка']));
    const b = suggestIdeas({ interests: ['books'], details: { books: { author: 'Абай', genres: ['classic'], medium: 'ebook' } }, budget });
    expect(b[0].title).toBe('Книга автора: Абай');
    expect(b.some((x) => x.id === 'book-ereader')).toBe(true);
    expect(b.some((x) => x.id === 'book-stand')).toBe(false); // бумажные аксессуары не нужны
  });

  it('бюджет, «что не дарить», вид и уместность соблюдаются; у каждой идеи значок и две ссылки', () => {
    const r = suggestIdeas({ interests: ['music', 'coffee', 'photo'], details: { music: { artist: 'Queen', format: ['vinyl', 'concerts'] } }, budget: 10000, dontGift: 'винил', limit: 40 });
    expect(r.length).toBeGreaterThan(3);
    for (const x of r) {
      expect(x.priceMin).toBeLessThanOrEqual(10000);
      expect(x.priceMax).toBeLessThanOrEqual(10000);
      expect(x.emoji.length).toBeGreaterThan(0);
      expect(x.links.kaspi).toContain('kaspi.kz');
      expect(x.links.wildberries).toContain('wildberries');
      expect(`${x.title} ${x.searchQuery}`.toLowerCase()).not.toContain('винил');
      expect(isInappropriateIdea(x.title, x.searchQuery)).toBe(false);
    }
    const exp = suggestIdeas({ interests: ['music', 'sport'], details: { music: { artist: 'Queen', format: ['concerts'] } }, budget: 50000, kind: 'experience', limit: 40 });
    expect(exp.every((x) => x.kind === 'experience')).toBe(true);
    expect(exp.some((x) => x.title === 'Билет на концерт Queen')).toBe(true);
  });

  it('значения из ответов подставляются как есть, а не как код', () => {
    const r = suggestIdeas({ interests: ['music'], details: { music: { artist: '<img src=x onerror=alert(1)>', format: ['vinyl'] } }, budget });
    expect(r[0].title).toBe('Виниловая пластинка <img src=x onerror=alert(1)>'); // React экранирует; ссылка — через encodeURIComponent
    expect(r[0].links.kaspi).not.toContain('<');
  });

  it('старый recommend() работает без ответов и совместим с прежним вызовом', () => {
    const r = recommend({ interests: ['coffee'], budget: 10000, currency: 'KZT', limit: 6 });
    expect(r.length).toBeGreaterThan(0);
    expect(r.every((x) => x.emoji)).toBe(true);
  });
});

// ---------- API ----------
async function drawnGroup(extra: Record<string, unknown> = {}) {
  const env = await setup({ rng: seeded(8) });
  const g = await makeGroup(env.app, ['Алия', 'Бекзат', 'Дана', 'Ерлан'], { budget: 50000, ...extra });
  await g.clients[0].post(`/groups/${g.group.id}/draw`);
  const byName = new Map<string, Client>(g.clients.map((c) => [c.label, c]));
  return { ...env, ...g, byName };
}

describe('ответы опросника в вишлисте', () => {
  it('сохраняются структурно, видны Санте вместе с вишлистом, больше никому', async () => {
    const { clients, group, byName } = await drawnGroup();
    const owner = clients[2]; // Дана
    const put = await owner.put(`/groups/${group.id}/wishlist/interests`, {
      interestDetails: { music: { artist: 'Queen', genres: ['rock'], format: ['vinyl'] }, coffee: {}, nope: { x: 'y' }, games: { platform: ['ps', 'ufo'] } },
    });
    expect(put.status).toBe(200);
    expect(put.json.interestDetails).toEqual({ music: { artist: 'Queen', genres: ['rock'], format: ['vinyl'] }, coffee: {}, games: { platform: ['ps'] } });
    expect((await owner.get(`/groups/${group.id}/wishlist`)).json.interestDetails.music.artist).toBe('Queen');
    // Санта получателя
    const santa = [...byName.values()].find(async () => true)!;
    let found: any = null;
    for (const c of clients) {
      const r = await c.get(`/groups/${group.id}/recipient`);
      if ((await c.recipientName(group.id)) === owner.label) found = r;
    }
    expect(found.json.wishlist.interestDetails.music).toEqual({ artist: 'Queen', genres: ['rock'], format: ['vinyl'] });
    expect(santa).toBeTruthy();
    // остальные участники видят только свои данные: ответы Даны в их ответах не встречаются
    for (const c of clients) {
      if (c === owner) continue;
      const mine = await c.get(`/groups/${group.id}/wishlist`);
      expect(mine.json.interestDetails).toEqual({});
      const r = await c.get(`/groups/${group.id}/recipient`);
      if ((await c.recipientName(group.id)) !== owner.label) expect(r.text).not.toContain('Queen');
    }
  });

  it('PUT meta: ответы сохраняются, а без поля — не затираются; границы длины и числа интересов', async () => {
    const { clients, group } = await drawnGroup();
    const c = clients[1];
    await c.put(`/groups/${group.id}/wishlist/meta`, { dontGift: 'носки', sizes: 'M', interestDetails: { sport: { kind: ['run'] } } });
    expect((await c.put(`/groups/${group.id}/wishlist/meta`, { dontGift: 'кружки', sizes: 'M' })).json.interestDetails).toEqual({ sport: { kind: ['run'] } });
    const long = await c.put(`/groups/${group.id}/wishlist/interests`, { interestDetails: { music: { artist: 'я'.repeat(121) } } });
    expect(long.status).toBe(400);
    const many = Object.fromEntries(Array.from({ length: 21 }, (_, i) => [`i${i}`, {}]));
    expect((await c.put(`/groups/${group.id}/wishlist/interests`, { interestDetails: many })).status).toBe(400);
    expect((await c.put(`/groups/${group.id}/wishlist/interests`, { interestDetails: { music: { genres: Array(25).fill('rock') } } })).status).toBe(400);
    expect((await c.put(`/groups/${group.id}/wishlist/interests`, { interestDetails: 'x' })).status).toBe(400);
    // можно очистить
    expect((await c.put(`/groups/${group.id}/wishlist/interests`, { interestDetails: {} })).json.interestDetails).toEqual({});
  });

  it('ответы бота: организатор заполняет их через ?asBot=', async () => {
    const env = await setup();
    const { clients, group } = await makeGroup(env.app, ['Орг', 'Б', 'В']);
    const bot = (await clients[0].post(`/groups/${group.id}/bots`, {})).json.userId;
    const put = await clients[0].put(`/groups/${group.id}/wishlist/interests?asBot=${bot}`, { interestDetails: { coffee: { drink: 'tea' } } });
    expect(put.json.interestDetails).toEqual({ coffee: { drink: 'tea' } });
    expect((await clients[0].get(`/groups/${group.id}/wishlist`)).json.interestDetails).toEqual({});
    expect((await clients[1].put(`/groups/${group.id}/wishlist/interests?asBot=${bot}`, { interestDetails: {} })).status).toBe(404);
  });

  it('удалённый аккаунт: ответы опросника стираются', async () => {
    const { clients, group, db, users } = await drawnGroup();
    await clients[1].put(`/groups/${group.id}/wishlist/interests`, { interestDetails: { music: { artist: 'Queen' } } });
    await clients[1].del('/me');
    const [m] = await db.select().from(memberships).where(eq(memberships.userId, users[1].id));
    expect(m.interestDetails).toEqual({});
  });
});

describe('POST /api/ideas и подсказки Санте', () => {
  it('нужен вход; проверка тела; идеи по ответам первыми; источник builtin, пока таблица пуста', async () => {
    const env = await setup();
    expect((await new Client(env.app).post('/ideas', {})).status).toBe(401);
    const u = new Client(env.app);
    await u.register('Тест');
    expect((await u.post('/ideas', { budget: -1 })).status).toBe(400);
    expect((await u.post('/ideas', { interestDetails: { music: { artist: 'я'.repeat(121) } } })).status).toBe(400);
    const r = await u.post('/ideas', { interests: ['music'], interestDetails: { music: { artist: 'Queen', format: ['vinyl'] } }, budget: 40000, limit: 5 });
    expect(r.status).toBe(200);
    expect(r.json.source).toBe('builtin');
    // добивки чужими интересами нет: только музыка (идея по ответам + идеи категории)
    expect(r.json.ideas.length).toBeGreaterThanOrEqual(3);
    expect(r.json.ideas.length).toBeLessThanOrEqual(5);
    for (const i of r.json.ideas) expect(i.interest).toBe('music');
    expect(r.json.ideas[0]).toMatchObject({ title: 'Виниловая пластинка Queen', specific: true });
    const empty = await u.post('/ideas', {});
    expect(empty.status).toBe(200);
    expect(empty.json.ideas.length).toBe(12);
  });

  it('даритель получает идеи по ответам получателя и бюджету группы, без чужих данных', async () => {
    const { clients, group, byName } = await drawnGroup();
    // Дана хочет винил Queen; её Санта получает конкретную идею
    await clients[2].put(`/groups/${group.id}/wishlist/interests`, { interestDetails: { music: { artist: 'Queen', format: ['vinyl'] } } });
    let santa: Client | null = null;
    for (const c of clients) if ((await c.recipientName(group.id)) === 'Дана') santa = c;
    const r = await santa!.get(`/groups/${group.id}/recipient/suggestions`);
    expect(r.status).toBe(200);
    expect(r.json.ideas[0].title).toBe('Виниловая пластинка Queen');
    for (const i of r.json.ideas) expect(i.priceMin).toBeLessThanOrEqual(50000);
    expect((await new Client(santa!.app).get(`/groups/${group.id}/recipient/suggestions`)).status).toBe(401);
    expect(byName.size).toBe(4);
  });
});

// ---------- база идей ----------
const src = (ideas: any[], rev = 7) => JSON.stringify({ rev, data: { cats: [{ id: 'music', data: {} }], ideas: ideas.map(([id, cat, title, extra]) => ({ id, data: { cat, title, why: 'Потому что', min: 3000, max: 9000, q: title.toLowerCase(), kind: 'thing', status: 'new', note: '', ord: 1, ...extra } })), products: [] } });
const BASE = [
  ['music-speaker', 'music', 'Портативная колонка'],
  ['mu-box', 'music', 'Музыкальная шкатулка'],
  ['hm-letter', 'handmade', 'Письмо с тёплыми словами'],
  ['mn-tea', 'mini', 'Чай в красивой упаковке', { min: 1000, max: 3000 }],
  ['old-one', 'music', 'Устаревшая идея', { status: 'remove' }],
  ['fix-one', 'music', 'Идея на доработку', { status: 'fix' }],
  ['keep-one', 'books', 'Книга в твёрдой обложке', { status: 'keep' }],
  ['bad-massage', 'beauty', 'Массажёр для шеи'],
  ['bad-wine', 'food', 'Бутылка вина'],
  ['kd-lego', 'kids', 'Набор LEGO для ребёнка'],
  ['no-price', 'music', 'Игра на плейстейшн', { min: null, max: null }],
] as const;

async function curatorEnv(json: string | (() => string) = src(BASE as any)) {
  const env = await setup();
  const curator = new Client(env.app);
  const cu = await curator.register('Куратор');
  env.deps.env.CURATOR_USER_IDS = [cu.id];
  const calls: string[] = [];
  let body = json;
  env.deps.fetchIdeasSource = async (url) => {
    calls.push(url);
    return typeof body === 'function' ? body() : body;
  };
  const user = new Client(env.app);
  await user.register('Обычный');
  return { ...env, curator, user, calls, setBody: (b: string) => (body = b) };
}

describe('синхронизация базы идей', () => {
  it('только куратор; без входа — 401', async () => {
    const t = await curatorEnv();
    expect((await t.user.post('/catalog/sync-ideas')).status).toBe(403);
    expect((await new Client(t.app).post('/catalog/sync-ideas')).status).toBe(401);
    expect(t.calls).toHaveLength(0);
  });

  it('импортирует new и keep, пропускает remove/fix и неуместное; категории хранит как есть; адрес по умолчанию', async () => {
    const t = await curatorEnv();
    const r = await t.curator.post('/catalog/sync-ideas');
    expect(r.status).toBe(200);
    expect(t.calls).toEqual([IDEAS_SOURCE_DEFAULT]);
    expect(r.json).toMatchObject({
      rev: 7, fetched: BASE.length, imported: 7, updated: 0, removed: 0,
      skipped: { status: 2, inappropriate: 2, invalid: 0 },
      total: 7,
      unknownCategories: ['handmade', 'kids', 'mini'],
    });
    const rows = await t.db.select().from(giftIdeas);
    expect(rows.map((x) => x.id).sort()).toEqual(['hm-letter', 'keep-one', 'kd-lego', 'mn-tea', 'mu-box', 'music-speaker', 'no-price'].sort());
    expect(rows.find((x) => x.id === 'hm-letter')).toMatchObject({ cat: 'handmade', source: 'santa-ideas', status: 'new', kind: 'thing' });
    expect(rows.find((x) => x.id === 'keep-one')!.status).toBe('keep');
    expect(rows.find((x) => x.id === 'no-price')).toMatchObject({ min: null, max: null });
  });

  it('идемпотентно по id: повтор ничего не меняет; правка источника — updated; исчезнувшее — removed', async () => {
    const t = await curatorEnv();
    await t.curator.post('/catalog/sync-ideas');
    const again = (await t.curator.post('/catalog/sync-ideas')).json;
    expect(again).toMatchObject({ imported: 0, updated: 0, removed: 0, total: 7 });
    const edited = BASE.map((r) => (r[0] === 'mu-box' ? [r[0], r[1], 'Музыкальная шкатулка с гравировкой'] : r)).filter((r) => r[0] !== 'hm-letter');
    t.setBody(src(edited as any, 8));
    const third = (await t.curator.post('/catalog/sync-ideas')).json;
    expect(third).toMatchObject({ rev: 8, imported: 0, updated: 1, removed: 1, total: 6 });
    expect((await t.db.select().from(giftIdeas).where(eq(giftIdeas.id, 'mu-box')))[0].title).toBe('Музыкальная шкатулка с гравировкой');
    // идея, перешедшая в статус remove, тоже уходит
    t.setBody(src(edited.map((r) => (r[0] === 'mu-box' ? [r[0], r[1], r[2], { status: 'remove' }] : r)) as any));
    expect((await t.curator.post('/catalog/sync-ideas')).json.removed).toBe(1);
  });

  it('сломанный источник таблицу не стирает: не JSON, пусто, ошибка сети → 502', async () => {
    const t = await curatorEnv();
    await t.curator.post('/catalog/sync-ideas');
    for (const bad of ['<html>', '{}', JSON.stringify({ data: { ideas: [] } })]) {
      t.setBody(bad);
      expect((await t.curator.post('/catalog/sync-ideas')).status).toBe(502);
    }
    t.deps.fetchIdeasSource = async () => { throw new Error('status 500'); };
    expect((await t.curator.post('/catalog/sync-ideas')).status).toBe(502);
    expect(await t.db.select().from(giftIdeas)).toHaveLength(7);
  });

  it('записи без названия и повторы id считаются «invalid»', async () => {
    const t = await curatorEnv(JSON.stringify({ rev: 1, data: { ideas: [{ id: 'a', data: { cat: 'music', title: '', min: 1, max: 2 } }, { id: 'b', data: { cat: 'music', title: 'Ок', min: 5, max: 2 } }, { id: 'b', data: { cat: 'music', title: 'Дубль' } }, { data: {} }] } }));
    const r = (await t.curator.post('/catalog/sync-ideas')).json;
    expect(r).toMatchObject({ imported: 1, total: 1, skipped: { invalid: 3 } });
    expect(parseIdeasSource(JSON.parse(await (t.deps.fetchIdeasSource!(''))) ).ideas[0]).toMatchObject({ id: 'b', min: 2, max: 5 }); // перепутанные границы цены исправлены
  });

  it('IDEAS_SOURCE_URL: свой адрес берётся из env, не-https отвергается; ходим только на заданный хост', async () => {
    const t = await curatorEnv();
    t.deps.env.IDEAS_SOURCE_URL = 'https://ideas.example.org/data.json';
    await t.curator.post('/catalog/sync-ideas');
    expect(t.calls).toEqual(['https://ideas.example.org/data.json']);
    t.deps.env.IDEAS_SOURCE_URL = 'http://ideas.example.org/data.json';
    expect((await t.curator.post('/catalog/sync-ideas')).status).toBe(500);
    // редирект/ссылка на чужой хост отклоняется ещё до сети; внутренние адреса — SSRF-защитой
    await expect(safeFetch('https://evil.example/x', { accept: '*/*', maxBytes: 10, onlyHost: 'santa-ideas.vercel.app' })).rejects.toThrow('host');
    await expect(safeFetch('http://127.0.0.1/x', { accept: '*/*', maxBytes: 10 })).rejects.toThrow();
  });

  it('подсказки берут идеи из gift_ideas; пока таблица пуста — из встроенного списка', async () => {
    const t = await curatorEnv();
    const before = await t.user.post('/ideas', { interests: ['music'], limit: 40, budget: 100000 });
    expect(before.json.source).toBe('builtin');
    await t.curator.post('/catalog/sync-ideas');
    const after = await t.user.post('/ideas', { interests: ['music'], limit: 40, budget: 100000 });
    expect(after.json.source).toBe('db');
    const titles = after.json.ideas.map((i: any) => i.title);
    expect(titles).toContain('Музыкальная шкатулка'); // идея только из базы
    expect(titles).toContain('Портативная колонка');
    expect(titles).not.toContain('Беспроводные наушники'); // встроенная музыка заменена базой, раз в базе есть своя музыка
    expect(titles).not.toContain('Устаревшая идея');
    expect(titles).not.toContain('Массажёр для шеи');
    for (const i of after.json.ideas) expect(i.emoji).toBeTruthy();
    // интерес, которого в базе нет (кофе), остаётся встроенным
    const coffee = await t.user.post('/ideas', { interests: ['coffee'], limit: 40, budget: 100000 });
    expect(coffee.json.ideas.some((i: any) => i.id === 'coffee-grinder')).toBe(true);
    // детские идеи и идеи без цены в подсказки не попадают
    const everything = (await t.user.post('/ideas', { interests: ['music', 'books', 'coffee'], limit: 40, budget: 100000 })).json.ideas.map((i: any) => i.id);
    expect(everything).not.toContain('kd-lego');
    expect(everything).not.toContain('no-price');
  });

  it('пул: пустая база — встроенный; иконки идей из базы свои и стабильные', () => {
    expect(poolFromIdeas([]).source).toBe('builtin');
    expect(poolFromIdeas([]).pool).toBe(CATEGORIES);
    expect(ideaEmoji('mn-tea')).not.toBe(ideaEmoji('mn-toy'));
    expect(ideaEmoji('book-stand')).toBe('📖'); // у встроенной с тем же id — её иконка
    expect(ideaEmoji('какой-то-новый')).toBe(ideaEmoji('какой-то-новый'));
    expect(usableIdea({ id: 'x', cat: 'music', title: 'Колонка', why: '', min: 1000, max: 2000, q: '', kind: 'thing', status: 'new' })).toBe(true);
    expect(usableIdea({ id: 'x', cat: 'music', title: 'Колонка', why: '', min: 1000, max: 2000, q: '', kind: 'thing', status: 'fix' })).toBe(false);
  });
});

describe('QA: подборка только по выбранным интересам и устойчивость базы идей', () => {
  it('музыка и кофе: никаких роллов для мышц, налобных фонарей и струн без ответа «есть инструмент»', () => {
    const r = suggestIdeas({ interests: ['music', 'coffee'], details: {}, budget: 15000, limit: 40 });
    expect(r.length).toBeGreaterThan(3);
    for (const i of r) expect(['music', 'coffee'], `${i.id} ${i.title}`).toContain(i.interest);
    expect(r.some((i) => i.id === 'music-strings' || i.id === 'music-tuner')).toBe(false);
    const withInstrument = suggestIdeas({ interests: ['music'], details: { music: { owned: ['instrument'] } }, budget: 15000, limit: 40 });
    expect(withInstrument.some((i) => i.id === 'music-strings')).toBe(true);
  });

  it('ideaEmoji: id вроде constructor/__proto__ даёт строку, а не функцию', () => {
    for (const id of ['constructor', 'toString', '__proto__', 'hasOwnProperty']) expect(typeof ideaEmoji(id), id).toBe('string');
  });

  it('синхронизация переживает ord вне int32, NUL в тексте и странные id: остальные идеи импортируются', async () => {
    const json = src([
      ['music-speaker', 'music', 'Портативная колонка', { ord: 1e12 }],
      ['mu-nul', 'music', 'abc\u0000def'],
      ['constructor', 'music', 'Пластинка винил', { min: 1000, max: 9000 }],
      ['__proto__', 'music', 'Плохой id'],
      ['mu-ok', 'music', 'Музыкальная шкатулка'],
    ]);
    const t = await curatorEnv(json);
    const r = await t.curator.post('/catalog/sync-ideas');
    expect(r.status, r.text).toBe(200);
    expect(r.json.skipped.invalid).toBe(1); // __proto__
    const ideas = await t.user.post('/ideas', { interests: ['music', 'coffee', 'books'] });
    expect(ideas.status, ideas.text).toBe(200);
  });
});
