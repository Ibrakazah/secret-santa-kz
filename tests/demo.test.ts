// Демо-данные: три группы по 6 человек, переписка с обеих сторон, благодарности, только позитивные уведомления,
// идемпотентность и защита демо-аккаунтов/ботов от удаления. Всё на PGlite, прод не затрагивается.
import { describe, it, expect } from 'vitest';
import { eq, sql } from 'drizzle-orm';
import { setup, Client } from './helpers';
import { seedDemo, resetDemo } from '../src/server/demo';
import { assignments, memberships, messages, users } from '../src/server/db/schema';

const fetcher = (app: { request: (p: string, i?: RequestInit) => Response | Promise<Response> }) => (path: string, init: RequestInit) =>
  Promise.resolve(app.request(path, init));

async function login(app: any, name: string) {
  const list = (await new Client(app).get('/auth/mock-users')).json as { id: string; name: string }[];
  const c = new Client(app);
  const r = await c.post('/auth/mock-login', { userId: list.find((u) => u.name === name)!.id });
  expect(r.status).toBe(200);
  return c;
}

describe('демо-данные', () => {
  it('три группы по 6 человек, живые чаты, раскрытие с благодарностями, чистые уведомления, идемпотентность', async () => {
    const { app, db } = await setup();
    const f = fetcher(app);
    expect(await seedDemo(f, db)).not.toBeNull();
    expect(await seedDemo(f, db)).toBeNull(); // повтор ничего не меняет

    const alia = await login(app, 'Алия');
    const gs = (await alia.get('/groups')).json as { id: string; name: string; status: string }[];
    expect(gs.map((g) => g.status).sort()).toEqual(['drawn', 'open', 'revealed']);
    const open = gs.find((g) => g.status === 'open')!, drawn = gs.find((g) => g.status === 'drawn')!, rev = gs.find((g) => g.status === 'revealed')!;

    for (const g of gs) {
      const d = (await alia.get(`/groups/${g.id}`)).json;
      expect(d.members.filter((m: any) => !m.gone && !m.isBot)).toHaveLength(6);
      expect(d.members.some((m: any) => m.gone || m.name === 'Удалённый пользователь')).toBe(false);
    }

    // вишлисты: 3–5 позиций, минимум 2 со ссылкой и фото
    const rows = await db.select().from(memberships).where(eq(memberships.groupId, open.id));
    expect(rows).toHaveLength(6);
    const items: any = await db.execute(sql`select user_id, url, image_url from wishlist_items where group_id = ${open.id}`);
    const per = new Map<string, { n: number; rich: number }>();
    for (const r of items.rows) {
      const p = per.get(r.user_id) ?? { n: 0, rich: 0 };
      p.n++;
      if (r.url && r.image_url) p.rich++;
      per.set(r.user_id, p);
    }
    expect(per.size).toBe(6);
    for (const p of per.values()) {
      expect(p.n).toBeGreaterThanOrEqual(3);
      expect(p.n).toBeLessThanOrEqual(5);
      expect(p.rich).toBeGreaterThanOrEqual(2);
    }

    // «после жеребьёвки»: куплено 4/6, получено 2/6, в каждой паре 4–6 сообщений с обеих сторон за два разных дня, ничего не скрыто
    const m = await db.select().from(memberships).where(eq(memberships.groupId, drawn.id));
    expect(m.filter((x) => x.bought)).toHaveLength(4);
    expect(m.filter((x) => x.received)).toHaveLength(2);
    for (const gid of [drawn.id, rev.id]) {
      const as = await db.select().from(assignments).where(eq(assignments.groupId, gid));
      expect(as).toHaveLength(6);
      for (const a of as) {
        const ms = await db.select().from(messages).where(eq(messages.assignmentId, a.id));
        expect(ms.length).toBeGreaterThanOrEqual(4);
        expect(ms.length).toBeLessThanOrEqual(6);
        expect(ms.some((x) => x.fromGiver)).toBe(true);
        expect(ms.some((x) => !x.fromGiver)).toBe(true);
        expect(ms.every((x) => x.masked === 0 && !x.body.includes('▒'))).toBe(true);
        expect(new Set(ms.map((x) => x.createdAt.toISOString().slice(0, 10))).size).toBeGreaterThanOrEqual(2);
      }
    }

    // раскрытие: все согласны, 6 пар, 3–4 благодарности
    const r = (await alia.get(`/groups/${rev.id}/reveal`)).json;
    expect(r.pairs).toHaveLength(6);
    const thanked = r.pairs.filter((p: any) => p.thanks).length;
    expect(thanked).toBeGreaterThanOrEqual(3);
    expect(thanked).toBeLessThanOrEqual(4);

    // у Алии в чате видны входящие пузыри
    for (const side of ['recipient', 'santa']) {
      const page = (await alia.get(`/groups/${drawn.id}/chat/${side}`)).json;
      expect(page.messages.some((x: any) => x.mine)).toBe(true);
      expect(page.messages.some((x: any) => !x.mine)).toBe(true);
    }

    // уведомления Алии: только позитивные, три непрочитанных
    const n = (await alia.get('/notifications')).json;
    expect(n.items.length).toBeGreaterThan(3);
    for (const x of n.items) expect(['drawn', 'message', 'reveal', 'reminder']).toContain(x.kind);
    expect(n.unread).toBe(3);
    expect(n.items.slice(0, 3).every((x: any) => !x.read)).toBe(true);
    const kinds = new Set(n.items.map((x: any) => x.kind));
    expect(kinds).toEqual(new Set(['drawn', 'message', 'reveal', 'reminder']));
  }, 180_000);

  it('сброс возвращает тот же состав и не оставляет мусорных групп демо-аккаунтов', async () => {
    const { app, db } = await setup();
    const f = fetcher(app);
    await seedDemo(f, db);
    const alia = await login(app, 'Алия');
    await alia.post('/groups', { name: 'JuryTest', budget: 1000, currency: 'KZT', drawAt: new Date(Date.now() + 86400_000).toISOString(), exchangeDate: new Date(Date.now() + 5 * 86400_000).toISOString().slice(0, 10), tz: 'Asia/Almaty', autoDraw: false });
    // вернувшийся после удаления аккаунт демо-пользователь: сброс его восстанавливает
    await db.update(users).set({ name: 'Удалённый пользователь', isDemo: false }).where(eq(users.name, 'Тимур'));
    await resetDemo(db, f);
    const names = ((await (await login(app, 'Алия')).get('/groups')).json as { name: string }[]).map((g) => g.name).sort();
    expect(names).toEqual(['Демо: до жеребьёвки', 'Демо: после жеребьёвки', 'Демо: раскрытие']);
  }, 180_000);

  it('ночной пересев не шлёт в Telegram: к демо-аккаунту может быть привязан чей-то настоящий чат (6.12 пришла пачка в 02:38)', async () => {
    const { app, db, sent, settle } = await setup();
    const internal = (path: string, init: RequestInit) => Promise.resolve(app.fetch(new Request('http://internal' + path, init)));
    await seedDemo(internal, db);
    await settle();
    await db.update(users).set({ tgChatId: 777 }).where(eq(users.name, 'Тимур'));
    sent.length = 0;
    await resetDemo(db, internal);
    await settle();
    const { flushOutbox } = await import('../src/server/notify/events');
    await flushOutbox(db, async (chatId, text, link) => void sent.push({ chatId, text, link }), 'https://santa.test');
    expect(sent.filter((m) => m.chatId === 777)).toEqual([]);
    // в ленте приложения уведомления пересева есть
    expect(((await (await login(app, 'Тимур')).get('/notifications')).json.items as unknown[]).length).toBeGreaterThan(0);
  }, 180_000);

  it('демо-аккаунты, демо-группы и их участники защищены от удаления; свои — удаляются как обычно', async () => {
    const { app, db } = await setup();
    await seedDemo(fetcher(app), db);
    const alia = await login(app, 'Алия');
    const bek = await login(app, 'Бекзат');
    const open = ((await alia.get('/groups')).json as { id: string; status: string }[]).find((g) => g.status === 'open')!;
    const members = (await alia.get(`/groups/${open.id}`)).json.members as { userId: string; name: string }[];
    const bekId = members.find((m) => m.name === 'Бекзат')!.userId;

    const bot = await alia.post(`/groups/${open.id}/bots`, {});
    expect(bot.status).toBe(201);
    const delBot = await alia.del(`/groups/${open.id}/bots/${bot.json.userId}`);
    expect(delBot.status).toBe(403);
    expect(delBot.json.error.message).toMatch(/Боты/);
    expect((await alia.del(`/groups/${open.id}/members/${bekId}`)).status).toBe(403); // организатор не удаляет демо-участника
    expect((await bek.del(`/groups/${open.id}/members/${bekId}`)).status).toBe(403); // и он не может выйти сам
    expect((await alia.del(`/groups/${open.id}`)).status).toBe(403);
    expect((await alia.del('/me')).status).toBe(403);
    expect((await alia.get('/me')).status).toBe(200);
    expect((await alia.get(`/groups/${open.id}`)).json.members).toHaveLength(7);

    // свой аккаунт и своя группа удаляются как раньше
    const real = new Client(app);
    await real.register('Свой человек');
    const g = await real.post('/groups', { name: 'Моя группа', budget: 1000, currency: 'KZT', drawAt: new Date(Date.now() + 86400_000).toISOString(), exchangeDate: new Date(Date.now() + 5 * 86400_000).toISOString().slice(0, 10), tz: 'Asia/Almaty', autoDraw: false });
    const mine = await real.post(`/groups/${g.json.group.id}/bots`, {});
    expect((await real.del(`/groups/${g.json.group.id}/bots/${mine.json.userId}`)).status).toBe(204);
    expect((await real.del(`/groups/${g.json.group.id}`)).status).toBe(204);
    expect((await real.del('/me')).status).toBe(204);
  }, 180_000);

  it('раунд атак №46: язык общего демо-героя не сохраняется на сервере, а старый сбрасывается ночью', async () => {
    const { app, db } = await setup();
    const f = fetcher(app);
    await seedDemo(f, db);
    const alia = await login(app, 'Алия');
    const r = await alia.patch('/me', { lang: 'kk' });
    expect(r.status).toBe(200);
    expect(r.json.lang).toBe('ru');
    expect((await (await login(app, 'Алия')).get('/me')).json.lang).toBe('ru');
    // аватар демо-герой менять может, язык — нет
    expect((await alia.patch('/me', { avatar: 'elf', lang: 'en' })).json).toMatchObject({ avatar: 'elf', lang: 'ru' });
    // язык, записанный раньше (до починки), ночной сброс возвращает
    await db.update(users).set({ lang: 'kk' }).where(eq(users.name, 'Алия'));
    await resetDemo(db, f);
    expect((await (await login(app, 'Алия')).get('/me')).json.lang).toBe('ru');
    // обычный аккаунт язык сохраняет
    const real = new Client(app);
    await real.register('Свой человек');
    expect((await real.patch('/me', { lang: 'kk' })).json.lang).toBe('kk');
  }, 180_000);

  it('раунд атак №45: общую демо-группу нельзя переименовать (и потом удалить), отменить в ней жеребьёвку или раскрыть раньше срока', async () => {
    const { app, db } = await setup();
    await seedDemo(fetcher(app), db);
    const alia = await login(app, 'Алия');
    const list = (await alia.get('/groups')).json as { id: string; name: string; status: string }[];
    const before = list.find((g) => g.name === 'Демо: до жеребьёвки')!;
    const after = list.find((g) => g.name === 'Демо: после жеребьёвки')!;
    const finale = list.find((g) => g.name === 'Демо: раскрытие')!;
    expect(finale.status).toBe('revealed'); // сид раскрыл финал сам — исключение для него работает

    // обход защиты от удаления через переименование
    const rename = await alia.patch(`/groups/${before.id}`, { name: 'Уже не демо' });
    expect(rename.status).toBe(403);
    expect(rename.json.error.message).toMatch(/Попробовать за минуту/);
    expect((await alia.del(`/groups/${before.id}`)).status).toBe(403);

    expect((await alia.post(`/groups/${after.id}/draw/cancel`)).status).toBe(403);
    expect((await alia.post(`/groups/${after.id}/reveal/open`, { confirmEarly: true })).status).toBe(403);
    const still = (await alia.get(`/groups/${after.id}`)).json;
    expect(still.group.status).toBe('drawn');

    // жеребьёвка в демо-группе по-прежнему доступна: это часть демо
    expect((await alia.post(`/groups/${before.id}/draw`)).status).toBe(200);

    // своя группа демо-героя (не из набора) и группы живых людей — как раньше
    const real = new Client(app);
    await real.register('Свой человек');
    const g = await real.post('/groups', { name: 'Демо: моя', budget: 1000, currency: 'KZT', drawAt: new Date(Date.now() + 86400_000).toISOString(), exchangeDate: new Date(Date.now() + 5 * 86400_000).toISOString().slice(0, 10), tz: 'Asia/Almaty' });
    expect((await real.patch(`/groups/${g.json.group.id}`, { name: 'Переименовал' })).status).toBe(200);
  }, 180_000);
});
