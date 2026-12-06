// Единое раскрытие (ADR-24): все пары — в одно время (revealAt) или по кнопке «Раскрыть сейчас»; до этого пары не видит никто.
import { describe, it, expect } from 'vitest';
import { eq } from 'drizzle-orm';
import { setup, makeGroup, seeded, type Client } from './helpers';
import { assignments, groups, notifications, users } from '../src/server/db/schema';
import { defaultRevealAt, effectiveRevealAt, secondsUntil, zonedTimeToUtc } from '../src/shared/time';

const T0 = new Date('2026-12-20T05:00:00Z');
const NAMES = ['Алия', 'Бекзат', 'Дана', 'Ерлан', 'Жанар'];

async function drawn(extra: Record<string, unknown> = {}, names = NAMES) {
  let clock = new Date(T0);
  const env = await setup({ rng: seeded(5), now: () => clock });
  const g = await makeGroup(env.app, names, { drawAt: '2026-12-21T05:00:00Z', exchangeDate: '2026-12-31', tz: 'Asia/Almaty', ...extra });
  const draw = await g.clients[0].post(`/groups/${g.group.id}/draw`);
  expect(draw.status).toBe(200);
  return { ...env, ...g, setClock: (d: Date) => (clock = d), draw };
}

const chainOf = async (clients: Client[], groupId: string) => {
  const m = new Map<string, string>();
  for (const c of clients) {
    m.set(c.label, (await c.recipientName(groupId))!); // ADR-44: из базы — API имени до раскрытия не отдаёт
  }
  return m;
};

describe('время по поясу группы', () => {
  it('12:00 дня вручения в UTC: Алматы, Москва, Нью-Йорк (зима и лето), Индия', () => {
    expect(zonedTimeToUtc('2026-12-31', 12, 0, 'Asia/Almaty').toISOString()).toBe('2026-12-31T07:00:00.000Z');
    expect(zonedTimeToUtc('2026-12-31', 12, 0, 'Europe/Moscow').toISOString()).toBe('2026-12-31T09:00:00.000Z');
    expect(zonedTimeToUtc('2026-12-31', 12, 0, 'America/New_York').toISOString()).toBe('2026-12-31T17:00:00.000Z');
    expect(zonedTimeToUtc('2026-07-01', 12, 0, 'America/New_York').toISOString()).toBe('2026-07-01T16:00:00.000Z'); // летнее время
    expect(zonedTimeToUtc('2026-03-08', 12, 0, 'America/New_York').toISOString()).toBe('2026-03-08T16:00:00.000Z'); // день перехода, после 02:00
    expect(zonedTimeToUtc('2026-12-31', 12, 0, 'Asia/Kolkata').toISOString()).toBe('2026-12-31T06:30:00.000Z');
    expect(zonedTimeToUtc('2026-12-31', 12, 0, 'UTC').toISOString()).toBe('2026-12-31T12:00:00.000Z');
  });

  it('по умолчанию — дата вручения 12:00; свой revealAt главнее; неверный пояс не роняет', () => {
    expect(defaultRevealAt('2026-12-31', 'Asia/Almaty').toISOString()).toBe('2026-12-31T07:00:00.000Z');
    expect(defaultRevealAt('2026-12-31', 'Не/Пояс').toISOString()).toBe('2026-12-31T12:00:00.000Z');
    const custom = new Date('2026-12-30T10:00:00Z');
    expect(effectiveRevealAt({ revealAt: custom, exchangeDate: '2026-12-31', tz: 'Asia/Almaty' })).toEqual(custom);
    expect(effectiveRevealAt({ revealAt: null, exchangeDate: '2026-12-31', tz: 'Asia/Almaty' }).toISOString()).toBe('2026-12-31T07:00:00.000Z');
    expect(secondsUntil(new Date('2026-12-31T07:00:00Z'), new Date('2026-12-31T06:59:30.400Z'))).toBe(30);
    expect(secondsUntil(new Date('2026-12-31T07:00:00Z'), new Date('2026-12-31T07:00:01Z'))).toBe(0);
  });
});

describe('время раскрытия в группе', () => {
  it('по умолчанию 12:00 дня вручения по поясу; следует за датой вручения, пока организатор не выбрал своё', async () => {
    const { clients, group } = await drawn();
    const d = (await clients[0].get(`/groups/${group.id}`)).json.group;
    expect(d.revealAt).toBe('2026-12-31T07:00:00.000Z');
    expect(d.revealAtCustom).toBe(false);
    expect((await clients[0].patch(`/groups/${group.id}`, { exchangeDate: '2027-01-02' })).json.group.revealAt).toBe('2027-01-02T07:00:00.000Z');
    // участник видит то же время
    expect((await clients[3].get(`/groups/${group.id}`)).json.group.revealAt).toBe('2027-01-02T07:00:00.000Z');
  });

  it('организатор меняет время до раскрытия; null возвращает значение по умолчанию; остальным нельзя', async () => {
    const { clients, group } = await drawn();
    const p = await clients[0].patch(`/groups/${group.id}`, { revealAt: '2026-12-30T18:00:00+05:00' });
    expect(p.status).toBe(200);
    expect(p.json.group).toMatchObject({ revealAt: '2026-12-30T13:00:00.000Z', revealAtCustom: true });
    expect((await clients[1].patch(`/groups/${group.id}`, { revealAt: '2026-12-30T18:00:00+05:00' })).status).toBe(403);
    const reset = await clients[0].patch(`/groups/${group.id}`, { revealAt: null });
    expect(reset.json.group).toMatchObject({ revealAt: '2026-12-31T07:00:00.000Z', revealAtCustom: false });
  });

  it('проверки: не в прошлом, не раньше жеребьёвки, не после раскрытия', async () => {
    const { clients, group, setClock } = await drawn();
    expect((await clients[0].patch(`/groups/${group.id}`, { revealAt: '2026-12-19T05:00:00Z' })).status).toBe(400); // прошло
    expect((await clients[0].patch(`/groups/${group.id}`, { revealAt: 'вчера' })).status).toBe(400);
    expect((await clients[0].patch(`/groups/${group.id}`, { revealAt: '2026-12-20T20:00:00Z' })).status).toBe(200); // раньше плановой даты (21-го), но жеребьёвка уже прошла — можно (находка атаки №7)
    expect((await clients[0].patch(`/groups/${group.id}`, { revealAt: '2026-12-25T00:00:00Z' })).status).toBe(200);
    setClock(new Date('2026-12-26T00:00:00Z'));
    expect((await clients[0].get(`/groups/${group.id}/reveal/status`)).json.revealed).toBe(true);
    expect((await clients[0].patch(`/groups/${group.id}`, { revealAt: '2027-01-01T00:00:00Z' })).status).toBe(409);
  });

  it('при создании группы можно сразу задать время раскрытия', async () => {
    const env = await setup();
    const { clients, group } = await makeGroup(env.app, ['А', 'Б', 'В'], { revealAt: '2027-12-30T09:00:00Z', exchangeDate: '2027-12-31', drawAt: '2027-12-01T09:00:00Z' });
    const d = (await clients[0].get(`/groups/${group.id}`)).json.group;
    expect(d).toMatchObject({ revealAt: '2027-12-30T09:00:00.000Z', revealAtCustom: true });
    const bad = await clients[0].post('/groups', { name: 'Х', budget: 1000, drawAt: '2027-12-01T09:00:00Z', exchangeDate: '2027-12-31', revealAt: '2027-11-01T09:00:00Z' });
    expect(bad.status).toBe(400);
  });
});

describe('до revealAt пары не видит никто', () => {
  it('ни статус, ни /reveal, ни остальные ответы не содержат чужих пар — в том числе у организатора и после «согласия»', async () => {
    const { clients, group, db, users: us } = await drawn();
    for (const c of clients) await c.post(`/groups/${group.id}/reveal/consent`, { value: true });
    const rows = await db.select().from(assignments).where(eq(assignments.groupId, group.id));
    for (const c of clients) {
      const st = await c.get(`/groups/${group.id}/reveal/status`);
      expect(st.status).toBe(200);
      expect(Object.keys(st.json).sort()).toEqual(['drawn', 'revealAt', 'revealed', 'revealedAt', 'secondsLeft', 'serverNow']);
      expect(st.json).toMatchObject({ revealed: false, revealedAt: null, drawn: true });
      expect(st.json.secondsLeft).toBe(Math.ceil((Date.parse('2026-12-31T07:00:00Z') - T0.getTime()) / 1000));
      const rv = await c.get(`/groups/${group.id}/reveal`);
      expect(rv.status).toBe(409);
      expect(rv.json.error.code).toBe('not_revealed');
      expect(rv.json.error.details).toEqual({ revealAt: '2026-12-31T07:00:00.000Z' });
      expect(rv.text).not.toContain('giver');
      // всё остальное — без id пар и без имён «чужих» пар
      const seen = (await Promise.all(['', '/progress', '/exclusions', '/santa', '/chat/santa', '/chat/recipient'].map((p) => c.get(`/groups/${group.id}${p}`)))).map((r) => r.text).join('\n')
        + (await c.get('/notifications')).text + (await c.get('/groups')).text;
      for (const r of rows) expect(seen).not.toContain(r.id);
    }
    // знает только «кому я дарю» — и больше ничего
    const chain = await chainOf(clients, group.id);
    expect(new Set(chain.values()).size).toBe(NAMES.length);
    expect(us.length).toBe(NAMES.length);
  });

  it('до жеребьёвки раскрывать нечего: drawn=false, /reveal — 409', async () => {
    const env = await setup({ now: () => T0 });
    const { clients, group } = await makeGroup(env.app, ['А', 'Б', 'В'], { drawAt: '2026-12-21T05:00:00Z', exchangeDate: '2026-12-31' });
    const st = (await clients[0].get(`/groups/${group.id}/reveal/status`)).json;
    expect(st).toMatchObject({ revealed: false, drawn: false });
    expect((await clients[0].get(`/groups/${group.id}/reveal`)).status).toBe(409);
    expect((await clients[0].post(`/groups/${group.id}/reveal/open`, { confirmEarly: true })).status).toBe(409);
  });

  it('чужая группа — 404, без сессии — 401', async () => {
    const env = await setup();
    const { clients, group } = await makeGroup(env.app, ['А', 'Б', 'В']);
    const { Client } = await import('./helpers');
    const stranger = new Client(env.app);
    await stranger.register('Чужой');
    expect((await stranger.get(`/groups/${group.id}/reveal/status`)).status).toBe(404);
    expect((await new Client(env.app).get(`/groups/${group.id}/reveal/status`)).status).toBe(401);
    expect(clients.length).toBe(3);
  });
});

describe('раскрытие в назначенное время', () => {
  it('за секунду до — закрыто; в revealAt — раскрыто всем разом; цепочка совпадает с тем, что знали дарители', async () => {
    const { clients, group, setClock } = await drawn();
    const chain = await chainOf(clients, group.id);
    setClock(new Date('2026-12-31T06:59:59Z'));
    const before = (await clients[1].get(`/groups/${group.id}/reveal/status`)).json;
    expect(before).toMatchObject({ revealed: false, secondsLeft: 1 });
    expect((await clients[1].get(`/groups/${group.id}/reveal`)).status).toBe(409);

    setClock(new Date('2026-12-31T07:00:00Z'));
    const at = (await clients[2].get(`/groups/${group.id}/reveal/status`)).json;
    expect(at).toMatchObject({ revealed: true, secondsLeft: 0, revealedAt: '2026-12-31T07:00:00.000Z' });
    for (const c of clients) {
      const r = await c.get(`/groups/${group.id}/reveal`);
      expect(r.status).toBe(200);
      expect(r.json.someHidden).toBe(false);
      expect(r.json.revealedAt).toBe('2026-12-31T07:00:00.000Z');
      expect(r.json.pairs).toHaveLength(NAMES.length);
      const got = new Map<string, string>(r.json.pairs.map((p: any) => [p.giver.name, p.receiver.name]));
      expect(got).toEqual(chain); // полная цепочка «Санта → получатель», одинаковая у всех
      expect(r.json.pairs.filter((p: any) => p.toMe)).toHaveLength(1);
      expect(r.json.pairs.find((p: any) => p.toMe).receiver.name).toBe(c.label);
    }
    // организатор после раскрытия тоже видит всю цепочку (в этом смысл раскрытия)
    expect((await clients[0].get(`/groups/${group.id}`)).json.group.status).toBe('revealed');
  });

  it('участник, не открывавший группу, всё равно раскрыт: достаточно любого запроса, cron тоже раскрывает', async () => {
    const { app, clients, group, setClock, db } = await drawn();
    setClock(new Date('2026-12-31T07:05:00Z'));
    const cron = await app.request('/api/cron', { method: 'POST', headers: { authorization: 'Bearer cron-secret' } });
    expect((await cron.json()).ran).toContain('reveal:1');
    const [g] = await db.select().from(groups).where(eq(groups.id, group.id));
    expect(g.status).toBe('revealed');
    expect(g.revealedAt!.toISOString()).toBe('2026-12-31T07:05:00.000Z');
    expect((await clients[4].get(`/groups/${group.id}/reveal`)).status).toBe(200);
  });

  it('идемпотентно: параллельные запросы и cron раскрывают один раз, уведомление у каждого ровно одно', async () => {
    const { app, clients, group, setClock, db, settle, users: us } = await drawn();
    setClock(new Date('2026-12-31T07:00:01Z'));
    await Promise.all([
      ...clients.map((c) => c.get(`/groups/${group.id}`)),
      ...clients.map((c) => c.get(`/groups/${group.id}/reveal/status`)),
      app.request('/api/cron', { method: 'POST', headers: { authorization: 'Bearer cron-secret' } }),
      app.request('/api/cron', { method: 'POST', headers: { authorization: 'Bearer cron-secret' } }),
    ]);
    await settle();
    const [g] = await db.select().from(groups).where(eq(groups.id, group.id));
    expect(g.status).toBe('revealed');
    const first = g.revealedAt!.toISOString();
    setClock(new Date('2026-12-31T09:00:00Z'));
    for (const c of clients) await c.get(`/groups/${group.id}/reveal/status`);
    await app.request('/api/cron', { method: 'POST', headers: { authorization: 'Bearer cron-secret' } });
    const [g2] = await db.select().from(groups).where(eq(groups.id, group.id));
    expect(g2.revealedAt!.toISOString()).toBe(first); // время раскрытия не «переезжает»
    for (const u of us) {
      const n = await db.select().from(notifications).where(eq(notifications.userId, u.id));
      expect(n.filter((x) => x.kind === 'reveal'), u.name).toHaveLength(1);
    }
  });

  it('уведомление в ленте и в Telegram: «Сейчас раскроются все пары», без имён Санты', async () => {
    const { clients, group, setClock, db, sent, settle, users: us } = await drawn();
    await db.update(users).set({ tgChatId: 7001 }).where(eq(users.id, us[1].id));
    setClock(new Date('2026-12-31T07:00:00Z'));
    await clients[0].get(`/groups/${group.id}`);
    await settle();
    const feed = (await clients[1].get('/notifications')).json.items.filter((i: any) => i.kind === 'reveal');
    expect(feed).toHaveLength(1);
    expect(feed[0].body).toContain('Сейчас раскроются все пары');
    expect(feed[0].link).toBe(`/g/${group.id}/reveal`);
    const tg = sent.filter((m) => m.chatId === 7001 && m.text.includes('Сейчас раскроются все пары'));
    expect(tg).toHaveLength(1);
    expect(tg[0].link).toBe(`https://santa.test/g/${group.id}/reveal`);
  });

  it('свой revealAt: раскрытие ровно в выбранный момент, а не в 12:00 дня вручения', async () => {
    const { clients, group, setClock } = await drawn();
    await clients[0].patch(`/groups/${group.id}`, { revealAt: '2026-12-25T21:00:00+05:00' }); // 16:00Z
    setClock(new Date('2026-12-25T15:59:59Z'));
    expect((await clients[1].get(`/groups/${group.id}/reveal/status`)).json.revealed).toBe(false);
    setClock(new Date('2026-12-25T16:00:00Z'));
    expect((await clients[1].get(`/groups/${group.id}/reveal/status`)).json.revealed).toBe(true);
  });

  it('часовой пояс: одна и та же дата вручения раскрывает группы в разное время по UTC', async () => {
    const almaty = await drawn({ tz: 'Asia/Almaty' });
    const ny = await drawn({ tz: 'America/New_York' });
    const t = new Date('2026-12-31T08:00:00Z'); // 13:00 в Алматы, 03:00 в Нью-Йорке
    almaty.setClock(t);
    ny.setClock(t);
    expect((await almaty.clients[0].get(`/groups/${almaty.group.id}/reveal/status`)).json.revealed).toBe(true);
    expect((await ny.clients[0].get(`/groups/${ny.group.id}/reveal/status`)).json).toMatchObject({ revealed: false, revealAt: '2026-12-31T17:00:00.000Z' });
  });
});

describe('«Раскрыть сейчас»', () => {
  it('только организатор; раньше времени — с подтверждением; открывает сразу всем; повтор безвреден', async () => {
    const { clients, group, db, users: us } = await drawn();
    expect((await clients[1].post(`/groups/${group.id}/reveal/open`, { confirmEarly: true })).status).toBe(403);
    expect((await clients[0].post(`/groups/${group.id}/reveal/open`, {})).status).toBe(409);
    expect((await clients[1].get(`/groups/${group.id}/reveal`)).status).toBe(409);
    expect((await clients[0].post(`/groups/${group.id}/reveal/open`, { confirmEarly: true })).status).toBe(204);
    for (const c of clients) expect((await c.get(`/groups/${group.id}/reveal`)).json.pairs).toHaveLength(NAMES.length);
    expect((await clients[0].post(`/groups/${group.id}/reveal/open`, { confirmEarly: true })).status).toBe(204);
    for (const u of us) expect((await db.select().from(notifications).where(eq(notifications.userId, u.id))).filter((x) => x.kind === 'reveal')).toHaveLength(1);
    // после раскрытия согласие менять нельзя, отменить жеребьёвку — тоже
    expect((await clients[1].post(`/groups/${group.id}/reveal/consent`, { value: true })).status).toBe(409);
    expect((await clients[0].post(`/groups/${group.id}/draw/cancel`)).status).toBe(409);
  });

  it('организатор удаляет группу после раскрытия; до раскрытия (drawn) — 409; не организатор — 403; всё вычищается каскадом', async () => {
    const { clients, group, db } = await drawn();
    expect((await clients[0].del(`/groups/${group.id}`)).status).toBe(409);
    await clients[0].post(`/groups/${group.id}/reveal/open`, { confirmEarly: true });
    expect((await clients[1].del(`/groups/${group.id}`)).status).toBe(403);
    expect((await clients[0].del(`/groups/${group.id}`)).status).toBe(204);
    expect((await clients[1].get(`/groups/${group.id}`)).status).toBe(404);
    expect(await db.select().from(assignments).where(eq(assignments.groupId, group.id))).toHaveLength(0);
  });

  it('все люди удалили аккаунты после раскрытия: группа не остаётся сиротой', async () => {
    const { clients, group, db } = await drawn();
    await clients[0].post(`/groups/${group.id}/reveal/open`, { confirmEarly: true });
    for (const c of clients) expect((await c.del('/me')).status).toBe(204);
    expect(await db.select().from(groups).where(eq(groups.id, group.id))).toHaveLength(0);
  });

  it('благодарность видна в общей цепочке', async () => {
    const { clients, group } = await drawn();
    expect((await clients[2].post(`/groups/${group.id}/thanks`, { text: 'Спасибо' })).status).toBe(409); // до раскрытия нельзя
    await clients[0].post(`/groups/${group.id}/reveal/open`, { confirmEarly: true });
    expect((await clients[2].post(`/groups/${group.id}/thanks`, { text: 'Спасибо, Санта!' })).status).toBe(204);
    const r = (await clients[4].get(`/groups/${group.id}/reveal`)).json;
    expect(r.pairs.find((p: any) => p.receiver.name === 'Дана').thanks).toBe('Спасибо, Санта!');
  });
});

describe('раскрытие не наступает «само» сразу после жеребьёвки', () => {
  it('смена даты вручения на прошедшую после жеребьёвки отклоняется, пары остаются закрытыми', async () => {
    const { clients, group } = await drawn();
    expect((await clients[0].patch(`/groups/${group.id}`, { exchangeDate: '2020-01-01' })).status).toBe(400);
    expect((await clients[1].get(`/groups/${group.id}/reveal`)).status).toBe(409);
    expect((await clients[1].get(`/groups/${group.id}`)).json.group.status).toBe('drawn');
  });

  it('жеребьёвка во второй половине дня вручения: 12:00 уже прошло — раскрытие не мгновенное', async () => {
    const now = new Date('2026-12-10T15:00:00Z'); // 20:00 в Алматы
    const env = await setup({ rng: seeded(5), now: () => now });
    const g = await makeGroup(env.app, ['Алия', 'Бекзат', 'Дана'], { drawAt: now.toISOString(), exchangeDate: '2026-12-10', tz: 'Asia/Almaty' });
    expect((await g.clients[0].post(`/groups/${g.group.id}/draw`)).status).toBe(200);
    const d = (await g.clients[1].get(`/groups/${g.group.id}`)).json.group;
    expect(d.status).toBe('drawn');
    expect(new Date(d.revealAt).getTime()).toBeGreaterThan(now.getTime());
    expect((await g.clients[1].get(`/groups/${g.group.id}/reveal`)).status).toBe(409);
  });

  it('жеребьёвка вечером в день вручения: время по умолчанию не раньше жеребьёвки', async () => {
    const now = new Date('2026-12-30T05:00:00Z');
    const env = await setup({ now: () => now });
    const g = await makeGroup(env.app, ['Алия', 'Бекзат', 'Дана'], { drawAt: '2026-12-31T15:00:00Z', exchangeDate: '2026-12-31', tz: 'Asia/Almaty' });
    const d = (await g.clients[0].get(`/groups/${g.group.id}`)).json.group;
    expect(d.revealAtCustom).toBe(false);
    expect(new Date(d.revealAt).getTime()).toBeGreaterThan(new Date(d.drawAt).getTime());
  });

  it('перенос жеребьёвки позже выбранного времени раскрытия — 400; несуществующая дата — 400, а не 500', async () => {
    const now = new Date('2026-12-10T05:00:00Z');
    const env = await setup({ now: () => now });
    const g = await makeGroup(env.app, ['Алия', 'Бекзат', 'Дана'], { drawAt: '2026-12-11T05:00:00Z', revealAt: '2026-12-12T05:00:00Z', exchangeDate: '2026-12-20', tz: 'Asia/Almaty' });
    expect((await g.clients[0].patch(`/groups/${g.group.id}`, { drawAt: '2026-12-15T05:00:00Z' })).status).toBe(400);
    for (const bad of ['2027-02-31', '2027-13-01', '2027-00-10']) {
      expect((await g.clients[0].patch(`/groups/${g.group.id}`, { exchangeDate: bad })).status).toBe(400);
      const c = await g.clients[0].post('/groups', { name: 'X', budget: 1000, currency: 'KZT', drawAt: '2026-12-11T05:00:00Z', exchangeDate: bad, tz: 'Asia/Almaty', autoDraw: false });
      expect(c.status).toBe(400);
    }
  });
});
