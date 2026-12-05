// Язык пользователя (ADR-40): хранится в профиле, уведомления пишутся на нём; серверный словарь полный.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { setup, makeGroup } from './helpers';
import { serverKeys } from '../src/server/i18n';

const NAMES = ['Алия', 'Бекзат', 'Дана'];

describe('язык пользователя на сервере', () => {
  it('PATCH /me {lang} сохраняется и отдаётся в /me; мусор отклоняется', async () => {
    const env = await setup();
    const g = await makeGroup(env.app, NAMES);
    expect((await g.clients[1].get('/me')).json.lang).toBe('ru');
    expect((await g.clients[1].patch('/me', { lang: 'kk' })).json.lang).toBe('kk');
    expect((await g.clients[1].get('/me')).json.lang).toBe('kk');
    expect((await g.clients[1].patch('/me', { lang: 'de' })).status).toBe(400);
  });

  it('уведомление о жеребьёвке приходит каждому на его языке, имя группы подставлено', async () => {
    const env = await setup();
    const g = await makeGroup(env.app, NAMES);
    await g.clients[1].patch('/me', { lang: 'kk' });
    await g.clients[2].patch('/me', { lang: 'en' });
    expect((await g.clients[0].post(`/groups/${g.group.id}/draw`)).status).toBe(200);
    const first = async (i: number) => (await g.clients[i].get('/notifications')).json.items.find((n: any) => n.kind === 'drawn');
    expect((await first(0)).title).toBe('Жеребьёвка прошла');
    expect((await first(1)).title).toBe('Жеребе тартылды');
    const en = await first(2);
    expect(en.title).toBe('The draw is done');
    expect(en.body).toMatch(/“.+”/);
    expect(en.body).not.toMatch(/\{group\}/);
  });

  it('каждый русский шаблон уведомлений и бота есть в kk и en', () => {
    const src = ['src/server/notify/events.ts', 'src/server/notify/routes.ts', 'src/server/routes/auth.ts']
      .map((f) => readFileSync(f, 'utf8'))
      .join('\n');
    const used = new Set<string>();
    // title/body в events.ts и sx(L, '...') в боте
    for (const m of src.matchAll(/(?:title|body): '([^']+)'/g)) used.add(m[1]);
    for (const m of src.matchAll(/sx\([^,]+, '([^']+)'/g)) used.add(m[1].replace(/\\n/g, '\n'));
    for (const m of src.matchAll(/title: kind === 'manual' \? '([^']+)' : kind === 'd0' \? '([^']+)' : '([^']+)'/g)) used.add(m[1]).add(m[2]).add(m[3]);
    for (const m of src.matchAll(/title: edited \? '([^']+)' : '([^']+)'/g)) used.add(m[1]).add(m[2]);
    const { kk, en } = serverKeys();
    expect(used.size).toBeGreaterThan(25);
    expect([...used].filter((k) => !kk.includes(k))).toEqual([]);
    expect([...used].filter((k) => !en.includes(k))).toEqual([]);
  });
});

describe('ИИ-идеи на языке Санты', () => {
  it('kk: русская подборка сразу, перевод вторым запросом, потом — из кэша', async () => {
    const systems: string[] = [];
    const ru = JSON.stringify({ ideas: [{ title: 'Карта гор', why: 'Для походов', priceMin: 3000, priceMax: 5000, searchQuery: 'карта гор' }] });
    const kk = JSON.stringify({ items: [{ title: 'Тау картасы', why: 'Жорыққа' }] });
    const env = await setup({ ai: { complete: async ({ system }) => (systems.push(system), system.startsWith('Переведи') ? kk : ru) } });
    const g = await makeGroup(env.app, NAMES);
    for (const c of g.clients) await c.post(`/groups/${g.group.id}/wishlist/items`, { title: 'Книга про горы' });
    await g.clients[0].post(`/groups/${g.group.id}/draw`);
    await g.clients[0].patch('/me', { lang: 'kk' });
    const first = (await g.clients[0].post(`/groups/${g.group.id}/recipient/ideas`)).json;
    expect(first).toMatchObject({ source: 'ai', translate: true });
    expect(first.ideas[0].title).toBe('Карта гор');
    const tr = await g.clients[0].post(`/groups/${g.group.id}/recipient/ideas/translate`);
    expect(tr.json.ideas[0]).toMatchObject({ title: 'Тау картасы', why: 'Жорыққа', searchQuery: 'карта гор', priceMax: 5000 });
    const again = (await g.clients[0].post(`/groups/${g.group.id}/recipient/ideas`)).json;
    expect(again).toMatchObject({ source: 'cache' });
    expect(again.translate).toBeUndefined();
    expect(again.ideas[0].title).toBe('Тау картасы');
    expect(systems).toHaveLength(3); // подборка + два параллельных перевода (DeepSeek и запасной)
    // русскому Санте перевод не нужен
    expect((await g.clients[1].post(`/groups/${g.group.id}/recipient/ideas/translate`)).status).toBe(409);
  });
});

describe('перевод идей: испорченный ответ модели', () => {
  it('латиница внутри казахского слова — перевод отклонён (409), русская подборка остаётся', async () => {
    const ru = JSON.stringify({ ideas: [{ title: 'Карта гор', why: 'Для походов', priceMin: 3000, priceMax: 5000, searchQuery: 'карта гор' }] });
    const bad = JSON.stringify({ items: [{ title: 'Алматы таularының картасы', why: 'Жорыққа' }] });
    const env = await setup({ ai: { complete: async ({ system }) => (system.startsWith('Переведи') ? bad : ru) } });
    const g = await makeGroup(env.app, NAMES);
    await g.clients[0].post(`/groups/${g.group.id}/draw`);
    await g.clients[0].patch('/me', { lang: 'kk' });
    expect((await g.clients[0].post(`/groups/${g.group.id}/recipient/ideas`)).json.translate).toBe(true);
    expect((await g.clients[0].post(`/groups/${g.group.id}/recipient/ideas/translate`)).status).toBe(409);
  });
});

describe('серверный словарь: запасные идеи и причины автожеребьёвки', () => {
  it('всё переведено на kk и en', async () => {
    const { fallbackIdeas } = await import('../src/server/ai/fallback');
    const { kk, en } = serverKeys();
    const need = [
      ...fallbackIdeas(1_000_000, 'KZT', '').flatMap((i) => [i.title, i.why]),
      'Для жеребьёвки нужно минимум 3 участника',
      'С такими исключениями жеребьёвка невозможна',
      'Исключений так много, что пары почти предопределены: уберите часть из них',
      'Внутренняя ошибка',
      'Открыть',
    ];
    expect(need.filter((k) => !kk.includes(k))).toEqual([]);
    expect(need.filter((k) => !en.includes(k))).toEqual([]);
  });
});

describe('уведомления после смены языка', () => {
  it('сменил язык — старое уведомление в колокольчике на новом языке', async () => {
    const env = await setup();
    const g = await makeGroup(env.app, NAMES);
    await g.clients[0].post(`/groups/${g.group.id}/draw`);
    const drawn = async () => (await g.clients[1].get('/notifications')).json.items.find((n: any) => n.kind === 'drawn');
    expect((await drawn()).title).toBe('Жеребьёвка прошла');
    await g.clients[1].patch('/me', { lang: 'en' });
    const en = await drawn();
    expect(en.title).toBe('The draw is done');
    expect(en.body).toMatch(/^Pairs are set/);
    await g.clients[1].patch('/me', { lang: 'kk' });
    expect((await drawn()).title).toBe('Жеребе тартылды');
  });
});
