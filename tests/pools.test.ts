// Складчина (ADR-37): учёт без платежей и, главное, без раскрытия Санты и без спойлера получателю.
import { describe, it, expect } from 'vitest';
import { eq } from 'drizzle-orm';
import { setup, makeGroup } from './helpers';
import { assignments } from '../src/server/db/schema';
import { deleteAccount } from '../src/server/account/index';

const NAMES = ['Алия', 'Бекзат', 'Дана', 'Ерлан', 'Жанар'];

async function drawn() {
  const env = await setup();
  const g = await makeGroup(env.app, NAMES);
  expect((await g.clients[0].post(`/groups/${g.group.id}/draw`)).status).toBe(200);
  const pairs = await env.db.select().from(assignments).where(eq(assignments.groupId, g.group.id));
  const idx = (id: string) => g.users.findIndex((u) => u.id === id);
  // Санта S получателя R; X и Y — остальные (не S и не R)
  const a = pairs[0];
  const S = idx(a.giverId);
  const R = idx(a.receiverId);
  const others = g.users.map((_, i) => i).filter((i) => i !== S && i !== R);
  return { ...env, ...g, S, R, X: others[0], Y: others[1], gid: g.group.id };
}

describe('складчина', () => {
  it('открывает только Санта своего получателя; получатель сбор не видит; ведущего не видно никому', async () => {
    const t = await drawn();
    const { clients: c, S, R, X, Y, gid, users } = t;
    const made = await c[S].post(`/groups/${gid}/pools`, { title: 'Наушники Sony', target: 60000 });
    expect(made.status).toBe(201);
    expect(made.json.pools[0]).toMatchObject({ mine: true, title: 'Наушники Sony', target: 60000, pledged: 0, people: [] });
    expect((await c[S].post(`/groups/${gid}/pools`, { title: 'Ещё', target: 1 })).status).toBe(409);

    // получатель: пусто и 404 на любые действия — как будто сбора нет
    expect((await c[R].get(`/groups/${gid}/pools`)).json.pools).toEqual([]);
    const pid = made.json.pools[0].id;
    expect((await c[R].post(`/groups/${gid}/pools/${pid}/pledge`, { amount: 1000 })).status).toBe(404);

    // остальные видят сбор для R, но не ведущего: ни id, ни имени Санты в ответе
    const seenX = await c[X].get(`/groups/${gid}/pools`);
    const seenY = await c[Y].get(`/groups/${gid}/pools`);
    expect(seenX.json.pools[0]).toMatchObject({ mine: false, people: null, receiver: { name: NAMES[R] } });
    for (const r of [seenX, seenY]) {
      expect(r.text).not.toContain(users[S].id);
      expect(r.text).not.toContain(NAMES[S]);
    }
    // ответы двум не-ведущим одинаковы по форме — по ним Санту не отличить
    expect(Object.keys(seenX.json.pools[0]).sort()).toEqual(Object.keys(seenY.json.pools[0]).sort());

    // уведомление пришло всем, кроме получателя, — включая самого ведущего
    for (let i = 0; i < NAMES.length; i++) {
      const has = ((await c[i].get('/notifications')).json.items as any[]).some((n) => n.kind === 'pool');
      expect(has).toBe(i !== R);
    }
    // ведущему — не «можно скинуться» про его же сбор, а своя формулировка (уведомление при этом есть: иначе по его отсутствию вычислили бы Санту)
    const mine = ((await c[S].get('/notifications')).json.items as any[]).find((n) => n.kind === 'pool');
    expect(mine.body).toContain('Вы открыли сбор');
    expect(mine.body).not.toContain('Можно скинуться');
    const other = ((await c[X].get('/notifications')).json.items as any[]).find((n) => n.kind === 'pool');
    expect(other.body).toContain('Можно скинуться');
  });

  it('обещания, отметка «деньги получены», «куплено»; имена скинувшихся видит только ведущий', async () => {
    const { clients: c, S, X, Y, gid, users } = await drawn();
    const pid = (await c[S].post(`/groups/${gid}/pools`, { title: 'Велосипед', target: 90000, url: 'https://kaspi.kz/shop/p/x-1/' })).json.pools[0].id;
    expect((await c[X].post(`/groups/${gid}/pools/${pid}/pledge`, { amount: 20000 })).status).toBe(200);
    const y = await c[Y].post(`/groups/${gid}/pools/${pid}/pledge`, { amount: 15000 });
    expect(y.json.pools[0]).toMatchObject({ pledged: 35000, contributors: 2, myAmount: 15000, people: null });
    expect(y.text).not.toContain(NAMES[X]); // Y не видит, что скинулся X

    // отметить «отдал» может только ведущий; чужой попытке — 404, как будто сбора нет
    expect((await c[X].post(`/groups/${gid}/pools/${pid}/paid`, { userId: users[Y].id, paid: true })).status).toBe(404);
    const lead = await c[S].post(`/groups/${gid}/pools/${pid}/paid`, { userId: users[X].id, paid: true });
    expect(lead.json.pools[0].paid).toBe(20000);
    expect(lead.json.pools[0].people.map((p: any) => p.name).sort()).toEqual([NAMES[X], NAMES[Y]].sort());
    expect((await c[X].get(`/groups/${gid}/pools`)).json.pools[0].myPaid).toBe(true);

    // изменил сумму — отметка «отдал» сбрасывается; 0 — отказался
    expect((await c[X].post(`/groups/${gid}/pools/${pid}/pledge`, { amount: 25000 })).json.pools[0].myPaid).toBe(false);
    expect((await c[Y].post(`/groups/${gid}/pools/${pid}/pledge`, { amount: 0 })).json.pools[0]).toMatchObject({ contributors: 1, myAmount: 0 });

    expect((await c[X].post(`/groups/${gid}/pools/${pid}/status`, { status: 'bought' })).status).toBe(404);
    expect((await c[S].post(`/groups/${gid}/pools/${pid}/status`, { status: 'bought' })).json.pools[0].status).toBe('bought');
    expect((await c[Y].post(`/groups/${gid}/pools/${pid}/pledge`, { amount: 1000 })).status).toBe(409);
  });

  it('отмена жеребьёвки удаляет сборы; после раскрытия получатель видит, что ему скинулись', async () => {
    const { clients: c, S, R, X, gid } = await drawn();
    const pid = (await c[S].post(`/groups/${gid}/pools`, { title: 'Кофемашина', target: 120000 })).json.pools[0].id;
    await c[X].post(`/groups/${gid}/pools/${pid}/pledge`, { amount: 30000 });
    expect((await c[0].post(`/groups/${gid}/draw/cancel`)).status).toBe(200);
    expect((await c[X].get(`/groups/${gid}/pools`)).json.pools).toEqual([]);
    expect(((await c[X].get('/notifications')).json.items as any[]).some((n) => n.kind === 'pool')).toBe(false);

    await c[0].post(`/groups/${gid}/draw`);
    const t2 = (await c[0].get(`/groups/${gid}/pools`)).json.pools;
    expect(t2).toEqual([]);
    // новый сбор после повторной жеребьёвки (кто из участников Санта — не знаем, пробуем всех) и раскрытие
    for (let i = 0; i < NAMES.length; i++) {
      const r = await c[i].post(`/groups/${gid}/pools`, { title: 'Плед', target: 20000 });
      if (r.status === 201) {
        // этот i — Санта кого-то; раскрываем и проверяем, что получатель теперь видит сбор
        await c[0].post(`/groups/${gid}/reveal/open`, { confirmEarly: true });
        const all = await Promise.all(c.map((cl) => cl.get(`/groups/${gid}/pools`)));
        expect(all.every((x) => x.json.pools.length === 1)).toBe(true);
        expect((await c[i].post(`/groups/${gid}/pools/${r.json.pools[0].id}/pledge`, { amount: 5 })).status).toBe(409);
        return;
      }
    }
    throw new Error('никто не смог открыть сбор');
  });

  it('до жеребьёвки сборов нет; посторонний — 404', async () => {
    const env = await setup();
    const { clients: c, group } = await makeGroup(env.app, NAMES.slice(0, 3));
    expect((await c[0].get(`/groups/${group.id}/pools`)).json.pools).toEqual([]);
    expect((await c[0].post(`/groups/${group.id}/pools`, { title: 'X', target: 100 })).status).toBe(409);
    const out = await makeGroup(env.app, ['Чужой', 'Ч2', 'Ч3']);
    expect((await out.clients[0].get(`/groups/${group.id}/pools`)).status).toBe(404);
  });
});

describe('складчина: раунд атак №27', () => {
  it('в сбор для ушедшего получателя новые обещания не принимаются, забрать своё можно', async () => {
    const { clients: c, S, R, X, Y, gid, db, users } = await drawn();
    const pid = (await c[S].post(`/groups/${gid}/pools`, { title: 'Пылесос', target: 50000 })).json.pools[0].id;
    expect((await c[X].post(`/groups/${gid}/pools/${pid}/pledge`, { amount: 5000 })).status).toBe(200);
    await deleteAccount(db, users[R].id);
    expect((await c[Y].post(`/groups/${gid}/pools/${pid}/pledge`, { amount: 600 })).status).toBe(409);
    expect((await c[X].post(`/groups/${gid}/pools/${pid}/pledge`, { amount: 7000 })).status).toBe(409);
    const out = await c[X].post(`/groups/${gid}/pools/${pid}/pledge`, { amount: 0 });
    expect(out.status).toBe(200);
    expect(out.json.pools[0].pledged).toBe(0);
  });

  it('отказ от взноса, который ведущий уже отметил полученным, не стирает отметку', async () => {
    const { clients: c, S, X, gid, users } = await drawn();
    const pid = (await c[S].post(`/groups/${gid}/pools`, { title: 'Пылесос', target: 50000 })).json.pools[0].id;
    await c[X].post(`/groups/${gid}/pools/${pid}/pledge`, { amount: 5000 });
    expect((await c[S].post(`/groups/${gid}/pools/${pid}/paid`, { userId: users[X].id, paid: true })).status).toBe(200);
    expect((await c[X].post(`/groups/${gid}/pools/${pid}/pledge`, { amount: 0 })).status).toBe(409);
    const seen = await c[S].get(`/groups/${gid}/pools`);
    expect(seen.json.pools[0]).toMatchObject({ pledged: 5000, paid: 5000, contributors: 1 });
  });

  it('«деньги получены» от того, кто не скидывался, — 404, а не ложный успех', async () => {
    const { clients: c, S, R, Y, gid, users } = await drawn();
    const pid = (await c[S].post(`/groups/${gid}/pools`, { title: 'Пылесос', target: 50000 })).json.pools[0].id;
    expect((await c[S].post(`/groups/${gid}/pools/${pid}/paid`, { userId: users[Y].id, paid: true })).status).toBe(404);
    expect((await c[S].post(`/groups/${gid}/pools/${pid}/paid`, { userId: users[R].id, paid: true })).status).toBe(404);
  });
});

describe('раунд атак №42: «удалить и открыть заново» как рассылка', () => {
  it('Санта открывает сбор в группе не больше 3 раз в сутки: каждое открытие уведомляет всех, кроме получателя', async () => {
    const { POOL_OPENS_PER_DAY } = await import('../src/server/pairs/pools');
    const t = await drawn();
    const { clients: c, S, X, gid } = t;
    const poolNotes = async () => ((await c[X].get('/notifications')).json.items as any[]).filter((n) => n.kind === 'pool').length;
    for (let i = 0; i < POOL_OPENS_PER_DAY; i++) {
      const made = await c[S].post(`/groups/${gid}/pools`, { title: `Сбор ${i}`, target: 10000 });
      expect(made.status).toBe(201);
      expect((await c[S].del(`/groups/${gid}/pools/${made.json.pools[0].id}`)).status).toBe(200);
    }
    expect(await poolNotes()).toBe(POOL_OPENS_PER_DAY);
    const over = await c[S].post(`/groups/${gid}/pools`, { title: 'Ещё раз', target: 10000 });
    expect(over.status).toBe(429);
    expect(await poolNotes()).toBe(POOL_OPENS_PER_DAY);
    // через сутки — снова можно
    const later = Date.now() + 86401_000;
    t.setNow(() => new Date(later));
    expect((await c[S].post(`/groups/${gid}/pools`, { title: 'Наутро', target: 10000 })).status).toBe(201);
  });
});
