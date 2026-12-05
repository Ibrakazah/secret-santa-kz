// Регресс-тесты на находки аудита сервера: утечки пар, таймауты ИИ, потери Telegram-уведомлений.
import { describe, it, expect } from 'vitest';
import { eq } from 'drizzle-orm';
import { setup, makeGroup, Client } from './helpers';
import { notifications, rateLimits, users as usersTable } from '../src/server/db/schema';
import { flushOutbox, OUTBOX_LEASE_MS } from '../src/server/notify/events';
import { giftIdeas } from '../src/server/ai/ideas';

const wishlist = { items: [], interests: [], interestDetails: {}, sizes: '', dontGift: '' } as any;

describe('server-1 / privacy-2: удаление Санты не меняет ответ /santa', () => {
  it('santaBought одинаковый до и после DELETE /me у Санты, который уже купил подарок', async () => {
    const { app } = await setup();
    const { clients, users, group } = await makeGroup(app, ['А', 'Б', 'В', 'Г', 'Д']);
    expect((await clients[0].post(`/groups/${group.id}/draw`)).status).toBe(200);
    // находим Санту участника 0 (получатель А)
    let santaIdx = -1;
    for (let i = 1; i < 5; i++) if ((await clients[i].get(`/groups/${group.id}/recipient`)).json.name === users[0].name) santaIdx = i;
    expect(santaIdx).toBeGreaterThan(0);
    expect((await clients[santaIdx].post(`/groups/${group.id}/bought`, { value: true })).status).toBe(204);

    const before = (await clients[0].get(`/groups/${group.id}/santa`)).json;
    expect(before).toEqual({ santaBought: true, santaGone: false });
    expect((await clients[santaIdx].del('/me')).status).toBe(204);
    const after = (await clients[0].get(`/groups/${group.id}/santa`)).json;
    expect(after).toEqual(before);
  });
});

describe('privacy-6: демо-аккаунты и настоящие люди не смешиваются в одной группе', () => {
  async function demoLogin(app: any, name = 'Алия') {
    const list = (await new Client(app).get('/auth/mock-users')).json as { id: string; name: string }[];
    const c = new Client(app);
    expect((await c.post('/auth/mock-login', { userId: list.find((u) => u.name === name)!.id })).status).toBe(200);
    return c;
  }

  it('демо-аккаунт не может вступить в группу настоящего человека', async () => {
    const { app } = await setup();
    const { group } = await makeGroup(app, ['Реальный1', 'Реальный2', 'Реальный3']);
    const demo = await demoLogin(app);
    const r = await demo.post(`/invites/${group.inviteCode}/join`);
    expect(r.status).toBe(403);
    expect((await demo.get(`/groups/${group.id}`)).status).not.toBe(200);
  });

  it('настоящий человек не может вступить в демо-группу; демо-аккаунты между собой — могут', async () => {
    const { app } = await setup();
    const alia = await demoLogin(app, 'Алия');
    const created = await alia.post('/groups', {
      name: 'Демо-тест', budget: 5000, currency: 'KZT', drawAt: new Date(Date.now() + 86400_000).toISOString(),
      exchangeDate: new Date(Date.now() + 7 * 86400_000).toISOString().slice(0, 10), tz: 'Asia/Almaty', autoDraw: false,
    });
    expect(created.status).toBe(201);
    const code = created.json.group.inviteCode;
    const real = new Client(app);
    await real.register('Посторонний');
    expect((await real.post(`/invites/${code}/join`)).status).toBe(403);
    const list = (await new Client(app).get('/auth/mock-users')).json as { id: string; name: string }[];
    const other = list.find((u) => u.name !== 'Алия')!;
    const demo2 = new Client(app);
    await demo2.post('/auth/mock-login', { userId: other.id });
    expect((await demo2.post(`/invites/${code}/join`)).status).toBe(200);
  });
});

describe('privacy-1: исключения не могут предопределить пары', () => {
  it('6 человек, исключения оставляют единственное паросочетание — жеребьёвка отклонена, check тоже говорит «нельзя»', async () => {
    const { app } = await setup();
    const { clients, users, group } = await makeGroup(app, ['Орг', 'Бек', 'Дана', 'Ерлан', 'Жанар', 'Тимур']);
    const id = users.map((u) => u.id);
    // разрешены только Орг<->Бек, Дана<->Ерлан, Жанар<->Тимур
    const allowed = new Set(['0-1', '1-0', '2-3', '3-2', '4-5', '5-4']);
    const pairs: [string, string][] = [];
    for (let a = 0; a < 6; a++) for (let b = a + 1; b < 6; b++) if (!allowed.has(`${a}-${b}`)) pairs.push([id[a], id[b]]);
    expect((await clients[0].put(`/groups/${group.id}/exclusions`, { pairs })).status).toBe(200);
    const check = await clients[0].post(`/groups/${group.id}/draw/check`);
    expect(check.json).toMatchObject({ ok: false, reason: 'too_constrained' });
    expect(check.json.blockers.length).toBeGreaterThan(0);
    const r = await clients[0].post(`/groups/${group.id}/draw`);
    expect(r.status).toBe(409);
    expect(r.json.error.code).toBe('draw_impossible');
    expect((await clients[1].get(`/groups/${group.id}/recipient`)).status).toBe(404);
  });

  it('5 человек: у каждого 2 варианта, но при одном выборе организатора все пары однозначны — отклонено', async () => {
    const { app } = await setup();
    const { clients, users, group } = await makeGroup(app, ['Орг', 'А', 'Б', 'В', 'Г']);
    // А не дарит Б и В: при «Орг → Г» остаётся единственная жеребьёвка
    await clients[0].put(`/groups/${group.id}/exclusions`, { pairs: [[users[1].id, users[2].id], [users[1].id, users[3].id]] });
    expect((await clients[0].post(`/groups/${group.id}/draw`)).status).toBe(409);
  });

  it('обычные исключения (пара супругов в группе из 6) не мешают', async () => {
    const { app } = await setup();
    const { clients, users, group } = await makeGroup(app, ['Орг', 'А', 'Б', 'В', 'Г', 'Д']);
    await clients[0].put(`/groups/${group.id}/exclusions`, { pairs: [[users[1].id, users[2].id], [users[3].id, users[4].id]] });
    expect((await clients[0].post(`/groups/${group.id}/draw`)).status).toBe(200);
  });
});

describe('server-2: идеи подарка укладываются в лимит функции', () => {
  it('в модель передаётся timeoutMs ≤ 7 с; зависшая модель → фолбэк, личный лимит не тратится', async () => {
    const seen: (number | undefined)[] = [];
    const ai = { complete: (i: { timeoutMs?: number }) => (seen.push(i.timeoutMs), new Promise<string>(() => {})) };
    const env = await setup({ ai });
    const t0 = Date.now();
    const r = await giftIdeas(env.deps, 'u-test', { wishlist, budget: 10000, currency: 'KZT' }, 50);
    expect(Date.now() - t0).toBeLessThan(2000);
    expect(r.source).toBe('fallback');
    expect(r.ideas.length).toBeGreaterThan(0);
    const [row] = await env.db.select().from(rateLimits).where(eq(rateLimits.key, 'ai:u-test'));
    expect(row.count).toBe(0);

    // через роут — с боевым таймаутом, не больше 7 с
    seen.length = 0;
    const ok = { complete: async (i: { timeoutMs?: number }) => (seen.push(i.timeoutMs), '{"ideas":[]}') };
    const env2 = await setup({ ai: ok });
    const { clients, group } = await makeGroup(env2.app, ['А', 'Б', 'В', 'Г']);
    await clients[0].post(`/groups/${group.id}/draw`);
    expect((await clients[0].post(`/groups/${group.id}/recipient/ideas`)).status).toBe(200);
    expect(seen[0]).toBeDefined();
    expect(seen[0]!).toBeLessThanOrEqual(7000);
  });
});

describe('server-4: досылка в Telegram не теряет уведомления и укладывается в бюджет', () => {
  async function withPending(count: number) {
    const env = await setup();
    const u = await new Client(env.app).register('Получатель');
    await env.db.update(usersTable).set({ tgChatId: 4242 }).where(eq(usersTable.id, u.id));
    await env.settle(); // фоновая досылка после регистрации иначе подхватит часть строк параллельно с тестом
    await env.db.insert(notifications).values(
      Array.from({ length: count }, (_, i) => ({ userId: u.id, kind: 'reminder', title: `T${i}`, body: 'b', dedupeKey: `t:${i}` })),
    );
    return env;
  }

  it('50 уведомлений при медленном Telegram: параллельно и не дольше бюджета', async () => {
    const env = await withPending(50);
    let n = 0;
    const t0 = Date.now();
    const sent = await flushOutbox(env.db, async () => { await new Promise((r) => setTimeout(r, 100)); n++; }, 'https://x', { budgetMs: 3000 });
    expect(Date.now() - t0).toBeLessThan(4500);
    expect(sent).toBe(50);
    expect(n).toBe(50);
  });

  it('зависшая отправка: вызов возвращается к сроку, а уведомление после истечения аренды досылается', async () => {
    const env = await withPending(1);
    const t0 = Date.now();
    expect(await flushOutbox(env.db, () => new Promise(() => {}), 'https://x', { budgetMs: 200 })).toBe(0);
    expect(Date.now() - t0).toBeLessThan(2000);
    const delivered: string[] = [];
    const ok = async (_c: number, t: string) => void delivered.push(t);
    // сразу — аренда ещё действует, повторно не шлём
    expect(await flushOutbox(env.db, ok, 'https://x')).toBe(0);
    // через минуту с лишним — аренда протухла, уведомление уходит
    const later = () => new Date(Date.now() + OUTBOX_LEASE_MS + 5000);
    expect(await flushOutbox(env.db, ok, 'https://x', { now: later })).toBe(1);
    expect(delivered).toHaveLength(1);
    const [row] = await env.db.select().from(notifications);
    expect(row.tgSentAt!.getTime()).toBeLessThan(Date.now() + 1000); // подтверждено настоящим временем
    expect(await flushOutbox(env.db, ok, 'https://x', { now: later })).toBe(0);
  });

  it('ошибка отправки возвращает уведомление в очередь, после 5 попыток — больше не пытаемся', async () => {
    const env = await withPending(1);
    for (let i = 0; i < 7; i++) await flushOutbox(env.db, async () => { throw new Error('tg down'); }, 'https://x');
    const [row] = await env.db.select().from(notifications);
    expect(row.tgAttempts).toBe(5);
    expect(row.tgSentAt).toBeNull();
  });
});
