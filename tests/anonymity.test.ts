// Тест-набор анонимности. ТЗ: «результат жеребьёвки не виден никому, кроме дарителя, в том числе организатору и через API».
//
// Главный приём — дифференциальный: один и тот же сценарий прогоняется дважды с РАЗНЫМИ результатами жеребьёвки.
// Если хоть один ответ API (или исходящее Telegram-сообщение) для участника отличается между прогонами —
// кроме разрешённого «кому я дарю», — значит ответ зависит от пар, то есть пары утекают.
import { describe, it, expect } from 'vitest';
import { setup, makeGroup, Client, seeded } from './helpers';
import { users as usersTable } from '../src/server/db/schema';
import { eq } from 'drizzle-orm';

const NAMES = ['Алия', 'Бекзат', 'Дана', 'Ерлан', 'Жанар'];

type Trace = Map<string, string[]>; // viewer → нормализованные ответы

async function scenario(seed: number) {
  const env = await setup({ rng: seeded(seed) });
  const { clients, users, group } = await makeGroup(env.app, NAMES);
  for (const c of clients) c.log = [];

  // Telegram привязан у всех — проверяем и исходящие сообщения
  for (let i = 0; i < users.length; i++) {
    await env.db.update(usersTable).set({ tgChatId: 1000 + i }).where(eq(usersTable.id, users[i].id));
  }
  for (const c of clients) {
    await c.post(`/groups/${group.id}/wishlist/items`, { title: `Хотелка ${c.label}` });
    await c.put(`/groups/${group.id}/wishlist/meta`, { dontGift: `не ${c.label}`, sizes: 'M' });
  }
  await clients[0].post(`/groups/${group.id}/draw`);

  // Каждый даритель пишет одинаковый текст; каждый получатель отвечает одинаково; все отмечают статусы.
  for (const c of clients) await c.post(`/groups/${group.id}/chat/recipient`, { text: 'Привет от Санты' });
  for (const c of clients) await c.post(`/groups/${group.id}/chat/santa`, { text: 'Спасибо!' });
  for (const c of clients.slice(0, 2)) await c.post(`/groups/${group.id}/bought`, { value: true });
  for (const c of clients.slice(0, 1)) await c.post(`/groups/${group.id}/received`, { value: true });
  await clients[0].post(`/groups/${group.id}/remind`);
  // «Угадай Санту»: каждый называет следующего по списку — ответ не должен зависеть от того, угадал ли он
  for (let i = 0; i < clients.length; i++) await clients[i].put(`/groups/${group.id}/guess`, { userId: users[(i + 1) % users.length].id });

  // Все GET-эндпоинты от имени каждого. Плюс попытки чужого: прогресс, исключения, чужие треды.
  const paths = [
    '/me', '/groups', `/groups/${group.id}`, `/groups/${group.id}/wishlist`, `/groups/${group.id}/santa`,
    `/groups/${group.id}/progress`, `/groups/${group.id}/exclusions`, `/groups/${group.id}/chat/santa`,
    `/groups/${group.id}/reveal`, `/invites/${group.inviteCode}`, '/notifications', `/groups/${group.id}/guess`,
  ];
  for (const c of clients) for (const p of paths) await c.get(p);
  // Разрешённое знание дарителя — отдельно (не сравнивается)
  for (const c of clients) {
    await c.get(`/groups/${group.id}/recipient`);
    await c.get(`/groups/${group.id}/chat/recipient`);
  }
  await env.app.request('/api/cron', { method: 'POST', headers: { authorization: 'Bearer cron-secret' } });
  await env.settle();

  // кто кому дарит в этом прогоне
  const pairs = new Map<string, string>();
  for (let i = 0; i < clients.length; i++) {
    // ADR-44: /recipient до раскрытия имени не отдаёт — пары знает только тест (из базы)
    pairs.set(NAMES[i], (await clients[i].recipientName(group.id))!);
  }

  const idToName = new Map(users.map((u) => [u.id, u.name]));
  const normalize = (s: string) => {
    let out = s;
    for (const [id, nm] of idToName) out = out.split(id).join(`<${nm}>`);
    out = out.split(group.id).join('<group>').split(group.inviteCode).join('<code>');
    out = out.replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, '<uuid>');
    out = out.replace(/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z/g, '<ts>');
    return out;
  };
  // Уведомления дарителю «{получатель} ответил(а)» — разрешённое знание дарителя (ссылка на его чат с получателем).
  const maskGiverOwn = (s: string) => s.replace(/"title":"[^"]*ответил\(а\)"/g, '"title":"<give>"');

  const trace: Trace = new Map();
  for (let i = 0; i < clients.length; i++) {
    // Разрешено отличаться: «кому я дарю» (знание дарителя) и «купил ли мой Санта» (знание получателя, без личности Санты).
    const allowed = new Set([`/groups/${group.id}/recipient`, `/groups/${group.id}/chat/recipient`, `/groups/${group.id}/santa`]);
    trace.set(
      NAMES[i],
      clients[i].log
        .filter((l) => !(l.method === 'GET' && allowed.has(l.path)))
        .filter((l) => !(l.method === 'POST' && l.path.endsWith('/chat/recipient')))
        .map((l) => `${l.method} ${normalize(l.path)} ${l.status} ${maskGiverOwn(normalize(l.text))}`),
    );
  }
  const tgByUser = new Map<string, string[]>();
  for (const m of env.sent) {
    const name = NAMES[m.chatId - 1000];
    const text = m.text.includes('ответил(а)') ? '<give>' : normalize(m.text);
    tgByUser.set(name, [...(tgByUser.get(name) ?? []), text].sort());
  }
  return { trace, tgByUser, pairs };
}

describe('анонимность пар', () => {
  it('ответы API и Telegram-сообщения для каждого участника (включая организатора) не зависят от результата жеребьёвки', async () => {
    const a = await scenario(11);
    let b = await scenario(12);
    for (let seed = 13; [...a.pairs].every(([g, r]) => b.pairs.get(g) === r); seed++) b = await scenario(seed);
    expect([...a.pairs].some(([g, r]) => b.pairs.get(g) !== r)).toBe(true); // жеребьёвки действительно разные

    for (const name of NAMES) {
      const ta = a.trace.get(name)!;
      const tb = b.trace.get(name)!;
      expect(tb.length).toBe(ta.length);
      for (let i = 0; i < ta.length; i++) expect(tb[i], `${name}: ${ta[i].slice(0, 80)}`).toBe(ta[i]);
      expect(b.tgByUser.get(name)).toEqual(a.tgByUser.get(name));
    }
  });

  it('сообщение в чате у получателя — ровно 4 поля, без автора', async () => {
    const { app } = await setup({ rng: seeded(3) });
    const { clients, group } = await makeGroup(app, ['А', 'Б', 'В', 'Г']);
    await clients[0].post(`/groups/${group.id}/draw`);
    for (const c of clients) await c.post(`/groups/${group.id}/chat/recipient`, { text: 'hi' });
    for (const c of clients) {
      const r = await c.get(`/groups/${group.id}/chat/santa`);
      expect(r.json.messages).toHaveLength(1);
      expect(Object.keys(r.json.messages[0]).sort()).toEqual(['at', 'mine', 'seq', 'text']);
    }
  });

  it('детали группы не содержат поштучных статусов (иначе «кто не купил» + «кто не получил» выдают пару)', async () => {
    const { app } = await setup();
    const { clients, group } = await makeGroup(app, ['А', 'Б', 'В', 'Г']);
    await clients[0].post(`/groups/${group.id}/draw`);
    const d = await clients[0].get(`/groups/${group.id}`);
    for (const m of d.json.members) expect(Object.keys(m).sort()).toEqual(['avatar', 'gone', 'isBot', 'isOrganizer', 'name', 'userId']);
    expect(d.text).not.toMatch(/bought.*bought/); // bought только в блоке me
  });

  it('IDOR: не-участник, случайный id и запрос без сессии ничего не получают', async () => {
    const { app } = await setup();
    const { clients, group } = await makeGroup(app, ['А', 'Б', 'В', 'Г']);
    await clients[0].post(`/groups/${group.id}/draw`);
    const stranger = new Client(app, 'Чужой');
    await stranger.register('Чужой');
    const anon = new Client(app, 'Аноним');
    const endpoints = [
      ['GET', `/groups/${group.id}`], ['GET', `/groups/${group.id}/recipient`], ['GET', `/groups/${group.id}/santa`],
      ['GET', `/groups/${group.id}/progress`], ['GET', `/groups/${group.id}/exclusions`], ['GET', `/groups/${group.id}/wishlist`],
      ['GET', `/groups/${group.id}/chat/santa`], ['GET', `/groups/${group.id}/chat/recipient`], ['GET', `/groups/${group.id}/reveal`],
      ['POST', `/groups/${group.id}/chat/santa`], ['POST', `/groups/${group.id}/recipient/ideas`], ['POST', `/groups/${group.id}/draw`],
    ] as const;
    for (const [m, p] of endpoints) {
      const s = await stranger.req(m, p, m === 'POST' ? { text: 'x' } : undefined);
      expect(s.status, `${m} ${p}`).toBe(404);
      const a = await anon.req(m, p, m === 'POST' ? { text: 'x' } : undefined);
      expect(a.status, `${m} ${p}`).toBe(401);
    }
    // чужая и несуществующая группа неотличимы
    const fake = await stranger.get('/groups/00000000-0000-4000-8000-000000000000');
    const real = await stranger.get(`/groups/${group.id}`);
    expect(fake.json).toEqual(real.json);
    expect((await stranger.get('/groups/not-a-uuid')).status).toBe(404);
  });

  it('организатор получает только свою пару; прогресс — только числа', async () => {
    const { app } = await setup();
    const { clients, group } = await makeGroup(app, ['Орг', 'Б', 'В', 'Г']);
    await clients[0].post(`/groups/${group.id}/draw`);
    const p = await clients[0].get(`/groups/${group.id}/progress`);
    expect(Object.keys(p.json).sort()).toEqual(['bought', 'received', 'total']);
    const r = await clients[0].get(`/groups/${group.id}/recipient`);
    expect(Object.keys(r.json).sort()).toEqual(['avatar', 'gone', 'hidden', 'name', 'wishlist']);
    // ADR-44: до раскрытия даритель не знает получателя — ни имени, ни аватара, ни id
    expect(r.json).toMatchObject({ name: '', avatar: 'gift', hidden: true });
  });

  it('уведомления наружу — белый список полей, без dedupe_key', async () => {
    const { app } = await setup();
    const { clients, group } = await makeGroup(app, ['А', 'Б', 'В']);
    await clients[0].post(`/groups/${group.id}/draw`);
    const n = await clients[1].get('/notifications');
    expect(n.json.items.length).toBeGreaterThan(0);
    for (const item of n.json.items) expect(Object.keys(item).sort()).toEqual(['at', 'body', 'id', 'kind', 'link', 'read', 'title']);
    expect(n.text).not.toMatch(/dedupe|giver|receiver|assignment/i);
  });

  it('все ответы API не кэшируются (no-store)', async () => {
    const { app } = await setup();
    const c = new Client(app);
    const r = await c.get('/auth/mock-users');
    expect(r.headers.get('cache-control')).toBe('no-store');
  });
});
