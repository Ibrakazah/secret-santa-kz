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
  it('kk: модель просят писать по-казахски, кэш отдельный от русского', async () => {
    const systems: string[] = [];
    const answer = JSON.stringify({ ideas: [{ title: 'Тау туралы кітап', why: 'Тауды жақсы көреді', priceMin: 3000, priceMax: 5000, searchQuery: 'книга про горы' }] });
    const env = await setup({ ai: { complete: async ({ system }) => (systems.push(system), answer) } });
    const g = await makeGroup(env.app, NAMES);
    for (const c of g.clients) await c.post(`/groups/${g.group.id}/wishlist/items`, { title: 'Книга про горы' });
    await g.clients[0].post(`/groups/${g.group.id}/draw`);
    expect((await g.clients[0].post(`/groups/${g.group.id}/recipient/ideas`)).json.source).toBe('ai');
    expect(systems[0]).not.toMatch(/казахском/);
    await g.clients[0].patch('/me', { lang: 'kk' });
    const r = await g.clients[0].post(`/groups/${g.group.id}/recipient/ideas`);
    expect(r.json.source).toBe('ai'); // не русский кэш
    expect(systems[1]).toMatch(/на казахском языке/);
    expect(systems[1]).toMatch(/searchQuery — по-русски/);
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
