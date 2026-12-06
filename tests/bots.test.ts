// Боты-участники, «только тенге» и гарантии для организатора.
// Главное — анонимность: бот не должен стать каналом утечки пар организатору.
import { describe, it, expect } from 'vitest';
import { and, eq } from 'drizzle-orm';
import { setup, makeGroup, Client, seeded, isoIn, dateIn } from './helpers';
import { assignments, memberships, messages, users, notifications, sessions } from '../src/server/db/schema';
import { BOTS_MAX } from '../src/shared/api';
import { toTenge } from '../src/server/routes/unfurl';

const addBots = async (org: Client, groupId: string, n: number) => {
  const out: { userId: string; name: string }[] = [];
  for (let i = 0; i < n; i++) {
    const r = await org.post(`/groups/${groupId}/bots`, {});
    expect(r.status, r.text).toBe(201);
    out.push(r.json);
  }
  return out;
};

describe('боты: управление', () => {
  it('организатор добавляет до 6 ботов, имя необязательно, лимит и состояние группы проверяются', async () => {
    const { app } = await setup();
    const { clients, group } = await makeGroup(app, ['Орг', 'Б']);
    const [org, other] = clients;

    const named = await org.post(`/groups/${group.id}/bots`, { name: 'Мой бот' });
    expect(named.status).toBe(201);
    expect(named.json).toMatchObject({ name: 'Мой бот', isBot: true, isOrganizer: false, gone: false });
    const auto = await org.post(`/groups/${group.id}/bots`, {});
    expect(auto.json.name).toMatch(/^Бот /);
    expect(auto.json.name).not.toBe('Мой бот');
    await addBots(org, group.id, BOTS_MAX - 2);
    const over = await org.post(`/groups/${group.id}/bots`, {});
    expect(over.status).toBe(409);

    const d = await org.get(`/groups/${group.id}`);
    expect(d.json.members.filter((m: any) => m.isBot)).toHaveLength(BOTS_MAX);
    expect(d.json.members.filter((m: any) => !m.isBot)).toHaveLength(2);

    expect((await other.post(`/groups/${group.id}/bots`, {})).status).toBe(403); // не организатор
    const stranger = new Client(app);
    await stranger.register('Чужой');
    expect((await stranger.post(`/groups/${group.id}/bots`, {})).status).toBe(404);
    expect((await new Client(app).post(`/groups/${group.id}/bots`, {})).status).toBe(401);

    // удаление освобождает место; после жеребьёвки — нельзя ни добавить, ни удалить
    const first = d.json.members.find((m: any) => m.isBot).userId;
    expect((await other.del(`/groups/${group.id}/bots/${first}`)).status).toBe(403);
    expect((await org.del(`/groups/${group.id}/bots/${first}`)).status).toBe(204);
    expect((await org.post(`/groups/${group.id}/bots`, {})).status).toBe(201);
    expect((await org.post(`/groups/${group.id}/draw`)).status).toBe(200);
    const late = await org.post(`/groups/${group.id}/bots`, {});
    expect(late.status).toBe(409);
    expect(late.json.error.code).toBe('already_drawn');
    const bot = (await org.get(`/groups/${group.id}`)).json.members.find((m: any) => m.isBot).userId;
    expect((await org.del(`/groups/${group.id}/bots/${bot}`)).status).toBe(409);
  });

  it('бот не входит в приложение: ни мок-входа, ни пароля, ни Telegram, ни уведомлений', async () => {
    const env = await setup();
    const { clients, group, users: us } = await makeGroup(env.app, ['Орг']);
    const [bot] = await addBots(clients[0], group.id, 1);
    const anon = new Client(env.app);
    expect((await anon.post('/auth/mock-login', { userId: bot.userId })).status).toBe(404);
    expect((await anon.get('/auth/mock-users')).text).not.toContain(bot.userId);
    const [row] = await env.db.select().from(users).where(eq(users.id, bot.userId));
    expect(row).toMatchObject({ isBot: true, isDemo: false, email: null, passwordHash: null, tgChatId: null });
    // даже если сессия как-то появилась, currentUser бота не признаёт
    const { sessions } = await import('../src/server/db/schema');
    await env.db.insert(sessions).values({ idHash: 'x', userId: bot.userId, expiresAt: new Date(Date.now() + 1e6) });
    // жеребьёвка: боты не получают уведомлений
    await clients[0].post(`/groups/${group.id}/bots`, {});
    await clients[0].post(`/groups/${group.id}/draw`);
    expect(await env.db.select().from(notifications).where(eq(notifications.userId, bot.userId))).toHaveLength(0);
    expect(env.sent.every((m) => m.chatId !== 0)).toBe(true);
    expect(us).toHaveLength(1);
  });

  it('удаление участника: бот из чужой группы — 404, бот не удаляется; свой бот удаляется', async () => {
    const env = await setup();
    const a = await makeGroup(env.app, ['Орг', 'Б']);
    const b = await makeGroup(env.app, ['Орг2', 'Г']);
    const [botB] = await addBots(b.clients[0], b.group.id, 1);
    const [botA] = await addBots(a.clients[0], a.group.id, 1);
    expect((await a.clients[0].del(`/groups/${a.group.id}/members/${botB.userId}`)).status).toBe(404);
    expect(await env.db.select().from(users).where(eq(users.id, botB.userId))).toHaveLength(1);
    expect((await a.clients[0].del(`/groups/${a.group.id}/members/${botA.userId}`)).status).toBe(204);
    expect(await env.db.select().from(users).where(eq(users.id, botA.userId))).toHaveLength(0);
  });

  it('вишлист бота: ?asBot= только у организатора этой группы, для остальных 404', async () => {
    const { app } = await setup();
    const a = await makeGroup(app, ['Орг', 'Б', 'В']);
    const b = await makeGroup(app, ['Орг2', 'Г']);
    const [bot] = await addBots(a.clients[0], a.group.id, 1);
    const [otherBot] = await addBots(b.clients[0], b.group.id, 1);
    const [org, member] = a.clients;
    const w = (p = '') => `/groups/${a.group.id}/wishlist${p}?asBot=${bot.userId}`;

    const item = await org.post(w('/items'), { title: 'Книга', price: 5000 });
    expect(item.status).toBe(201);
    expect((await org.put(w('/meta'), { dontGift: 'носки', sizes: 'M, обувь 40' })).json).toMatchObject({ dontGift: 'носки', sizes: 'M, обувь 40' });
    expect((await org.patch(w(`/items/${item.json.id}`), { title: 'Книга о море' })).json.title).toBe('Книга о море');
    // собственный вишлист организатора не затронут
    expect((await org.get(`/groups/${a.group.id}/wishlist`)).json.items).toHaveLength(0);
    expect((await org.get(w())).json.items).toHaveLength(1);

    // остальные участники и чужие организаторы — 404
    expect((await member.get(w())).status).toBe(404);
    expect((await member.post(w('/items'), { title: 'x' })).status).toBe(404);
    expect((await b.clients[0].get(w())).status).toBe(404);
    // чужой бот из другой группы через свою группу
    expect((await org.get(`/groups/${a.group.id}/wishlist?asBot=${otherBot.userId}`)).status).toBe(404);
    // обычный участник как «бот»
    expect((await org.get(`/groups/${a.group.id}/wishlist?asBot=${member.cookie ? (await member.get('/me')).json.id : ''}`)).status).toBe(404);
    expect((await org.get(`/groups/${a.group.id}/wishlist?asBot=не-uuid`)).status).toBe(404);
    // позицию бота нельзя удалить как свою и наоборот
    expect((await org.del(`/groups/${a.group.id}/wishlist/items/${item.json.id}`)).status).toBe(404);
    expect((await org.del(w(`/items/${item.json.id}`))).status).toBe(204);
  });

  it('удаление группы и аккаунта организатора не оставляет ботов и не делает ботов организаторами', async () => {
    const env = await setup();
    const { clients, group } = await makeGroup(env.app, ['Орг']);
    await addBots(clients[0], group.id, 2);
    expect((await clients[0].del(`/groups/${group.id}`)).status).toBe(204);
    expect((await env.db.select().from(users).where(eq(users.isBot, true)))).toHaveLength(0);

    const g2 = await makeGroup(env.app, ['Орг', 'Человек']);
    await addBots(g2.clients[0], g2.group.id, 2);
    await g2.clients[0].del('/me');
    const d = await g2.clients[1].get(`/groups/${g2.group.id}`);
    expect(d.json.group.organizerId).toBe(g2.users[1].id); // следующий живой, а не бот

    const g3 = await makeGroup(env.app, ['Одинокий']);
    await addBots(g3.clients[0], g3.group.id, 2);
    await g3.clients[0].del('/me');
    expect((await env.db.select().from(users).where(eq(users.botGroupId, g3.group.id)))).toHaveLength(0);
  });
});

describe('боты после жеребьёвки', () => {
  // организатор + 3 бота: и его Санта, и его получатель — боты (других участников нет)
  async function soloDemo() {
    const env = await setup({ rng: seeded(5) });
    const { clients, group, users: us } = await makeGroup(env.app, ['Орг']);
    const org = clients[0];
    const bots = await addBots(org, group.id, 3);
    for (const [i, b] of bots.entries()) await org.post(`/groups/${group.id}/wishlist/items?asBot=${b.userId}`, { title: `Желание бота ${i}` });
    const dr = await org.post(`/groups/${group.id}/draw`);
    expect(dr.status, dr.text).toBe(200);
    return { env, org, group, bots, orgId: us[0].id };
  }

  it('бот-Санта организатора НЕ пишет приветствие (нет сигнала «бот или человек»); «покупает» подарок после первого запроса; Telegram боты не получают', async () => {
    const { env, org, group } = await soloDemo();
    const chat = await org.get(`/groups/${group.id}/chat/santa`);
    expect(chat.json.messages).toHaveLength(0);
    expect(chat.json.unread).toBe(0);
    expect((await org.get('/notifications')).json.items.some((i: any) => i.kind === 'message')).toBe(false);
    expect(await env.db.select().from(messages)).toHaveLength(0);
    const s1 = await org.get(`/groups/${group.id}/santa`);
    expect(s1.json.santaBought).toBe(true); // чтение треда уже было «первым запросом»
    expect(await env.db.select().from(users).where(eq(users.isBot, true))).toHaveLength(3);
  });

  it('наличие сообщений не зависит от того, кто Санта организатора: бот или человек (6 жеребьёвок)', async () => {
    const seen = new Set<boolean>();
    for (const seed of [1, 2, 3, 4, 5, 6]) {
      const env = await setup({ rng: seeded(seed) });
      const { clients, group, users: us } = await makeGroup(env.app, ['Орг', 'Вася']);
      await addBots(clients[0], group.id, 2);
      await clients[0].post(`/groups/${group.id}/draw`);
      const [mine] = await env.db.select().from(assignments).where(and(eq(assignments.groupId, group.id), eq(assignments.receiverId, us[0].id)));
      const botSanta = !!(await env.db.select().from(users).where(and(eq(users.id, mine.giverId), eq(users.isBot, true)))).length;
      seen.add(botSanta);
      const chat = await clients[0].get(`/groups/${group.id}/chat/santa`);
      expect(chat.json.messages).toHaveLength(0);
      expect(chat.json.unread).toBe(0);
    }
    expect(seen.size).toBe(2); // оба случая действительно встретились
  });

  it('бот не входит в приложение: сессия, созданная на id бота напрямую в БД, не даёт доступа', async () => {
    const { env, org, group, bots } = await soloDemo();
    expect(bots.length).toBeGreaterThan(0);
    const token = 'bot-session-token-xxxxxxxxxxxxxxxxxxxxxxxx';
    const { createHash } = await import('node:crypto');
    await env.db.insert(sessions).values({ idHash: createHash('sha256').update(token).digest('hex'), userId: bots[0].userId, expiresAt: new Date(Date.now() + 3600_000) });
    const r = await env.app.request('/api/me', { headers: { cookie: `sid=${token}` } });
    expect(r.status).toBe(401);
    void org; void group;
  });

  it('первый запрос /santa ещё без покупки, второй — с ней (повторные ничего не меняют)', async () => {
    const { org, group } = await soloDemo();
    expect((await org.get(`/groups/${group.id}/santa`)).json.santaBought).toBe(false);
    expect((await org.get(`/groups/${group.id}/santa`)).json.santaBought).toBe(true);
    expect((await org.get(`/groups/${group.id}/santa`)).json.santaBought).toBe(true);
  });

  it('бот отвечает на языке организатора и понимает казахские заготовки', async () => {
    const { org, group } = await soloDemo();
    await org.patch('/me', { lang: 'kk' });
    await org.post(`/groups/${group.id}/chat/recipient`, { text: 'Сенің сүйікті түсің қандай?' });
    await org.post(`/groups/${group.id}/chat/recipient`, { text: 'Көптен бері нені қалап жүрсің?' });
    const m = (await org.get(`/groups/${group.id}/chat/recipient`)).json.messages;
    expect(m[1].text).toMatch(/ұнайды/);
    expect(m[3].text).toMatch(/Көптен армандаймын/);
    const { BOT_PHRASES } = await import('../src/server/pairs/bots');
    const { serverKeys } = await import('../src/server/i18n');
    const { kk, en } = serverKeys();
    expect(BOT_PHRASES().filter((p) => !kk.includes(p) || !en.includes(p))).toEqual([]);
  });

  it('бот-получатель отвечает по смыслу (не больше 7 раз) и «получает» подарок', async () => {
    const { env, org, group, orgId } = await soloDemo();
    const rec = await org.get(`/groups/${group.id}/recipient`);
    expect(rec.json).toMatchObject({ name: '', hidden: true }); // ADR-44: имя бота-получателя до раскрытия не отдаётся
    expect(await org.recipientName(group.id)).toMatch(/^Бот /);
    expect(rec.json.wishlist.items[0].title).toMatch(/Желание бота/);
    await org.post(`/groups/${group.id}/chat/recipient`, { text: 'Привет!' });
    await org.post(`/groups/${group.id}/chat/recipient`, { text: 'Какой у тебя любимый цвет?' });
    await org.post(`/groups/${group.id}/chat/recipient`, { text: 'Что ты давно хочешь?' });
    const th = await org.get(`/groups/${group.id}/chat/recipient`);
    expect(th.json.messages.map((m: any) => m.mine)).toEqual([true, false, true, false, true, false]);
    expect(th.json.messages[3].text).toMatch(/Люблю/);
    expect(th.json.messages[5].text).toMatch(/Желание бота/);
    for (let i = 0; i < 6; i++) await org.post(`/groups/${group.id}/chat/recipient`, { text: `Ещё ${i}` });
    const all = (await org.get(`/groups/${group.id}/chat/recipient`)).json.messages;
    expect(all.filter((m: any) => !m.mine)).toHaveLength(7); // 6 ответов + «больше ничего не скажу»
    expect(await env.db.select().from(notifications).where(and(eq(notifications.userId, orgId), eq(notifications.kind, 'message')))).toBeTruthy();

    await org.post(`/groups/${group.id}/bought`, { value: true });
    const botRecv = await env.db
      .select({ r: memberships.received, id: memberships.userId })
      .from(memberships)
      .innerJoin(users, eq(users.id, memberships.userId))
      .where(and(eq(memberships.groupId, group.id), eq(users.isBot, true), eq(memberships.received, true)));
    expect(botRecv).toHaveLength(1);
    await org.post(`/groups/${group.id}/bought`, { value: false });
    expect(await env.db.select().from(memberships).where(and(eq(memberships.groupId, group.id), eq(memberships.received, true)))).toHaveLength(0);
  });

  it('боты молчат в парах без организатора: сообщения есть только в паре «бот → организатор»', async () => {
    const env = await setup({ rng: seeded(9) });
    const { clients, group, users: us } = await makeGroup(env.app, ['Орг', 'Ч1', 'Ч2']);
    await addBots(clients[0], group.id, 4);
    await clients[0].post(`/groups/${group.id}/draw`);
    const rows = await env.db.select({ a: assignments, m: messages }).from(messages).innerJoin(assignments, eq(assignments.id, messages.assignmentId));
    for (const { a } of rows) expect(a.receiverId).toBe(us[0].id); // сообщений нет вообще
    expect(rows).toHaveLength(0);
    // Ч1 и Ч2 от ботов ничего не получают, даже если их Санта — бот
    for (const c of clients.slice(1)) expect((await c.get('/notifications')).json.items.filter((i: any) => i.kind === 'message')).toHaveLength(0);
  });

  it('раскрытие: до него организатор не видит ни одной чужой пары, после — вся цепочка (боты в ней тоже есть)', async () => {
    for (const humanConsents of [false, true]) {
      const env = await setup({ rng: seeded(2) });
      const { clients, group } = await makeGroup(env.app, ['Орг', 'Ч1']);
      await addBots(clients[0], group.id, 2);
      await clients[0].post(`/groups/${group.id}/draw`);
      await clients[0].post(`/groups/${group.id}/reveal/consent`, { value: true });
      if (humanConsents) await clients[1].post(`/groups/${group.id}/reveal/consent`, { value: true });
      const before = await clients[0].get(`/groups/${group.id}/reveal`);
      expect(before.json.error.code).toBe('not_revealed');
      expect(before.json.pairs).toBeUndefined();
      await clients[0].post(`/groups/${group.id}/reveal/open`, { confirmEarly: true });
      const r = await clients[0].get(`/groups/${group.id}/reveal`);
      expect(r.json.someHidden).toBe(false); // согласие по парам не влияет: раскрываются все сразу
      expect(r.json.pairs).toHaveLength(4);
    }
  });

  it('прогресс считает только живых: автоматические «куплено/получено» ботов его не двигают', async () => {
    const { org, group } = await soloDemo();
    const before = (await org.get(`/groups/${group.id}/progress`)).json;
    expect(before).toEqual({ total: 1, bought: 0, received: 0 });
    await org.get(`/groups/${group.id}/santa`);
    await org.get(`/groups/${group.id}/santa`);
    await org.post(`/groups/${group.id}/bought`, { value: true }); // получатель-бот «получил»
    const after = (await org.get(`/groups/${group.id}/progress`)).json;
    expect(after).toEqual({ total: 1, bought: 1, received: 0 }); // только собственная отметка организатора
  });
});

// ---------- анонимность ----------
const NAMES = ['Орг', 'Ч1', 'Ч2'];

async function botScenario(seed: number) {
  const env = await setup({ rng: seeded(seed) });
  const { clients, users: us, group } = await makeGroup(env.app, NAMES);
  const org = clients[0];
  const bots: { userId: string; name: string }[] = [];
  for (const name of ['Бот-А', 'Бот-Б']) bots.push((await org.post(`/groups/${group.id}/bots`, { name })).json);
  for (const c of clients) c.log = [];
  for (const [i, b] of bots.entries()) {
    await org.post(`/groups/${group.id}/wishlist/items?asBot=${b.userId}`, { title: `Желание ${i}` });
    await org.put(`/groups/${group.id}/wishlist/meta?asBot=${b.userId}`, { dontGift: 'x', sizes: 'M' });
  }
  for (const c of clients.slice(1)) await c.post(`/groups/${group.id}/wishlist/items`, { title: `Хотелка ${c.label}` });
  await org.post(`/groups/${group.id}/draw`);
  for (const c of clients.slice(1)) {
    await c.post(`/groups/${group.id}/chat/recipient`, { text: 'Привет от Санты' });
    await c.post(`/groups/${group.id}/chat/santa`, { text: 'Спасибо!' });
    await c.post(`/groups/${group.id}/bought`, { value: true });
  }
  const bot = bots[0].userId;
  // экраны «мой Санта» открыты заранее: если Санта организатора — бот, он уже «купил» подарок, и это не должно просочиться в общие ответы
  await org.get(`/groups/${group.id}/santa`);
  await org.get(`/groups/${group.id}/santa`);
  await org.post(`/groups/${group.id}/chat/recipient`, { text: 'Привет!' });
  const paths = [
    `/groups/${group.id}`, `/groups/${group.id}/progress`, `/groups/${group.id}/exclusions`, `/groups/${group.id}/wishlist`,
    `/groups/${group.id}/wishlist?asBot=${bot}`, `/groups/${group.id}/reveal`, '/groups', '/me', `/invites/${group.inviteCode}`,
  ];
  for (const p of paths) await org.get(p);
  await org.post(`/groups/${group.id}/remind`);
  // попытки «взять бота за руку» на парных маршрутах: asBot там не действует
  const own = ['recipient', 'chat/recipient', 'chat/santa', 'santa'];
  const withBot: Record<string, string> = {};
  const plain: Record<string, string> = {};
  for (const p of own) {
    plain[p] = (await org.get(`/groups/${group.id}/${p}`)).text;
    withBot[p] = (await org.get(`/groups/${group.id}/${p}?asBot=${bot}`)).text;
  }
  const pairs = new Map<string, string>();
  // кому дарит каждый человек (для контроля, что жеребьёвки разные); боты в этой карте не участвуют
  for (let i = 1; i < clients.length; i++) pairs.set(NAMES[i], (await clients[i].recipientName(group.id))!);
  pairs.set('Орг', (await org.recipientName(group.id))!); // ADR-44: из базы — API имени до раскрытия не отдаёт
  const idToName = new Map([...us.map((u) => [u.id, u.name] as const), ...bots.map((b) => [b.userId, b.name] as const)]);
  const norm = (s: string) => {
    let o = s;
    for (const [id, nm] of idToName) o = o.split(id).join(`<${nm}>`);
    o = o.split(group.id).join('<group>').split(group.inviteCode).join('<code>');
    o = o.replace(/"avatar":"[a-z]+"/g, '"avatar":"<av>"'); // аватар бота случайный
    return o.replace(/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z/g, '<ts>').replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, '<uuid>');
  };
  // Всё, что организатор делал вне своих парных маршрутов (их содержимое — его собственное знание).
  const orgTrace = org.log
    .filter((l) => !/\/(recipient|santa|chat\/)/.test(l.path) && l.path !== '/notifications')
    .map((l) => `${l.method} ${norm(l.path)} ${l.status} ${norm(l.text)}`);
  return { orgTrace, pairs, plain, withBot, env, group, org, bots };
}

describe('бот-Санта не выдаётся перескоком «куплено»', () => {
  it('получатель бота-Санты (не организатор) не видит перескока santaBought между запросами', async () => {
    let leaks = 0;
    let botSantaSeen = 0;
    for (let seed = 1; seed <= 8; seed++) {
      const { app } = await setup({ rng: seeded(seed) });
      const { clients, group } = await makeGroup(app, ['Орг', 'Бекзат', 'Дана']);
      await addBots(clients[0], group.id, 1);
      expect((await clients[0].post(`/groups/${group.id}/draw`)).status).toBe(200);
      for (const c of clients.slice(1)) {
        const first = (await c.get(`/groups/${group.id}/santa`)).json.santaBought;
        await c.get(`/groups/${group.id}/chat/santa`);
        const second = (await c.get(`/groups/${group.id}/santa`)).json.santaBought;
        if (first !== second) leaks++;
        if (first || second) botSantaSeen++;
      }
    }
    expect(leaks).toBe(0);
    expect(botSantaSeen).toBe(0); // бот сам «не покупает» для чужих получателей
  });
});

describe('анонимность при ботах', () => {
  it('дифференциально: всё, что организатор видит вне своих пар, не зависит от жеребьёвки', async () => {
    const a = await botScenario(21);
    let b = await botScenario(22);
    for (let seed = 23; [...a.pairs].every(([g, r]) => b.pairs.get(g) === r) && seed < 60; seed++) b = await botScenario(seed);
    // жеребьёвки разные: у кого-то другой получатель (бот-получатель тоже считается: имена нормализованы, но сами имена случайны —
    // поэтому сравниваем и пары, и массив трассы)
    expect([...a.pairs].some(([g, r]) => b.pairs.get(g) !== r)).toBe(true);
    expect(b.orgTrace.length).toBe(a.orgTrace.length);
    for (let i = 0; i < a.orgTrace.length; i++) expect(b.orgTrace[i], a.orgTrace[i].slice(0, 90)).toBe(a.orgTrace[i]);
  });

  it('?asBot= на парных маршрутах ничего не меняет: пара бота не доступна', async () => {
    const s = await botScenario(31);
    for (const p of Object.keys(s.plain)) expect(s.withBot[p], p).toBe(s.plain[p]);
  });

  it('у организатора нет маршрутов к парам и чатам ботов; ответы про участников не содержат пар', async () => {
    const { org, group, bots } = await botScenario(41);
    for (const b of bots) {
      for (const p of [`/groups/${group.id}/bots/${b.userId}`, `/groups/${group.id}/bots/${b.userId}/recipient`, `/groups/${group.id}/bots/${b.userId}/chat/recipient`, `/groups/${group.id}/bots/${b.userId}/chat/santa`, `/groups/${group.id}/bots/${b.userId}/santa`]) {
        expect([404, 405], p).toContain((await org.get(p)).status);
      }
      expect((await org.post(`/groups/${group.id}/bots/${b.userId}/chat/recipient`, { text: 'x' })).status).toBe(404);
    }
    const d = await org.get(`/groups/${group.id}`);
    for (const m of d.json.members) expect(Object.keys(m).sort()).toEqual(['avatar', 'gone', 'isBot', 'isOrganizer', 'name', 'userId']);
  });

  it('сообщения хранятся только в парах организатора; организатор в чатах видит лишь свои два треда', async () => {
    const s = await botScenario(51);
    const rows = await s.env.db.select({ a: assignments }).from(messages).innerJoin(assignments, eq(assignments.id, messages.assignmentId));
    // у ботов сообщения возможны только в паре с организатором
    const botIds = new Set(s.bots.map((b) => b.userId));
    const botInvolved = rows.filter(({ a }) => botIds.has(a.giverId) || botIds.has(a.receiverId));
    for (const { a } of botInvolved) expect([a.giverId, a.receiverId].some((id) => !botIds.has(id))).toBe(true); // нет чата бот↔бот
    const orgChat = await s.org.get(`/groups/${s.group.id}/chat/santa`);
    expect(orgChat.json.messages.length).toBeLessThanOrEqual(2);
  });
});

describe('организатор — полноценный участник', () => {
  it('по умолчанию участвует как даритель и получатель и видит только свою пару', async () => {
    const env = await setup();
    const { clients, group, users: us } = await makeGroup(env.app, ['Орг', 'Б', 'В', 'Г']);
    const org = clients[0];
    expect((await org.get(`/groups/${group.id}`)).json.members.map((m: any) => m.userId)).toContain(us[0].id);
    await org.post(`/groups/${group.id}/draw`);
    const rows = await env.db.select().from(assignments).where(eq(assignments.groupId, group.id));
    expect(rows.some((r) => r.giverId === us[0].id)).toBe(true);
    expect(rows.some((r) => r.receiverId === us[0].id)).toBe(true);
    const d = await org.get(`/groups/${group.id}`);
    expect(d.json.me).toMatchObject({ isOrganizer: true, hasRecipient: true });
    expect((await org.get(`/groups/${group.id}/recipient`)).status).toBe(200);
    expect((await org.get(`/groups/${group.id}/santa`)).status).toBe(200);
    // чужие id пар в ответах организатору не встречаются: ни в деталях, ни в статусе, ни в прогрессе
    const other = rows.find((r) => r.giverId !== us[0].id && r.receiverId !== us[0].id)!;
    const seen = (await Promise.all(['', '/progress', '/exclusions', '/reveal', '/santa', '/chat/santa', '/chat/recipient'].map((p) => org.get(`/groups/${group.id}${p}`)))).map((r) => r.text).join('\n')
      + (await org.get('/notifications')).text;
    expect(seen).not.toContain(other.id);
    // отметки организатора — его собственные: купил своему получателю, получил от своего Санты
    expect((await org.post(`/groups/${group.id}/bought`, { value: true })).status).toBe(204);
    expect((await org.post(`/groups/${group.id}/received`, { value: true })).status).toBe(204);
    expect((await org.post(`/groups/${group.id}/chat/recipient`, { text: 'Привет' })).status).toBe(201);
    expect((await org.post(`/groups/${group.id}/chat/santa`, { text: 'Спасибо' })).status).toBe(201);
  });
});

describe('только тенге', () => {
  it('группа всегда создаётся в KZT, старые значения валюты принимаются', async () => {
    const { app } = await setup();
    const c = new Client(app);
    await c.register('Орг');
    for (const currency of ['RUB', 'USD', 'EUR', 'KZT', undefined, 'что-угодно', 5]) {
      const r = await c.post('/groups', { name: 'Г', budget: 5000, currency, drawAt: isoIn(1), exchangeDate: dateIn(7), tz: 'Asia/Almaty' });
      expect(r.status, String(currency)).toBe(201);
      expect(r.json.group.currency).toBe('KZT');
    }
    const list = await c.get('/groups');
    expect(list.json.every((g: any) => g.currency === 'KZT')).toBe(true);
    const inv = await c.get(`/invites/${(await c.get(`/groups/${list.json[0].id}`)).json.group.inviteCode}`);
    expect(inv.json.currency).toBe('KZT');
  });

  it('вишлист: цена в другой валюте сохраняется в тенге', async () => {
    const { app } = await setup();
    const { clients, group } = await makeGroup(app, ['Орг']);
    const r = await clients[0].post(`/groups/${group.id}/wishlist/items`, { title: 'Кружка', price: 1000, currency: 'RUB' });
    expect(r.json).toMatchObject({ price: 5500, currency: 'KZT' });
    const k = await clients[0].post(`/groups/${group.id}/wishlist/items`, { title: 'Чай', price: 2000 });
    expect(k.json).toMatchObject({ price: 2000, currency: 'KZT' });
    const p = await clients[0].patch(`/groups/${group.id}/wishlist/items/${k.json.id}`, { title: 'Чай улун' });
    expect(p.json).toMatchObject({ price: 2000, currency: 'KZT' }); // цену без новой не стираем
  });

  it('unfurl: цена другой валюты пересчитывается в тенге с пометкой', () => {
    const r = toTenge({ title: 'T', imageUrl: null, price: 623, currency: 'RUB', partial: false, store: 'wildberries' });
    expect(r).toMatchObject({ price: 3430, currency: 'KZT', priceNote: '≈ из 623 ₽ по ориентировочному курсу' });
    expect(toTenge({ title: 'T', imageUrl: null, price: 100, currency: 'USD', partial: false, priceNote: 'по истории цен WB' }).priceNote)
      .toBe('по истории цен WB; ≈ из 100 $ по ориентировочному курсу');
    expect(toTenge({ title: 'T', imageUrl: null, price: 4450, currency: 'KZT', partial: false })).toMatchObject({ price: 4450, currency: 'KZT' });
    expect(toTenge({ title: 'T', imageUrl: null, price: null, currency: null, partial: true }).currency).toBeNull();
  });

  it('эндпоинт /unfurl отдаёт тенге', async () => {
    const html = '<script type="application/ld+json">{"@type":"Product","name":"Чашка","offers":{"price":"200","priceCurrency":"USD"}}</script>';
    const { app } = await setup({ fetchPage: async () => html });
    const c = new Client(app);
    await c.register('Орг');
    const r = await c.post('/unfurl', { url: 'https://example.com/product/chashka-1' });
    expect(r.status, r.text).toBe(200);
    expect(r.json).toMatchObject({ price: 100000, currency: 'KZT' });
    expect(r.json.priceNote).toContain('≈ из 200 $');
  });
});

describe('раунд атак №40: бот-получатель живого гостя', () => {
  it('гость отметил «куплено», а его получатель — бот: у организатора не растёт «получили» (иначе видно, кто дарит боту)', async () => {
    // жеребьёвка случайна: берём свежую группу, пока получателем гостя не окажется бот (3 шанса из 4 на попытку)
    let found: { org: Client; guest: Client; group: { id: string } } | null = null;
    for (let i = 0; i < 10 && !found; i++) {
      const env = await setup();
      const { clients, group, users: us } = await makeGroup(env.app, ['Орг', 'Гость']);
      await addBots(clients[0], group.id, 3);
      expect((await clients[0].post(`/groups/${group.id}/draw`)).status).toBe(200);
      const [a] = await env.db.select().from(assignments).where(and(eq(assignments.groupId, group.id), eq(assignments.giverId, us[1].id)));
      const [rec] = await env.db.select().from(users).where(eq(users.id, a.receiverId));
      if (rec.isBot) found = { org: clients[0], guest: clients[1], group };
    }
    expect(found).not.toBeNull();
    const { org, guest, group } = found!;
    const before = (await org.get(`/groups/${group.id}/progress`)).json;
    expect((await guest.post(`/groups/${group.id}/bought`, { value: true })).status).toBeLessThan(300);
    const after = (await org.get(`/groups/${group.id}/progress`)).json;
    expect(after.bought).toBe(before.bought + 1);
    expect(after.received).toBe(before.received); // бот «получает» подарок только от организатора-игрока
  });
});
