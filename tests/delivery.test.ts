// Анонимная доставка (ADR-38): пункт выдачи видит только Санта получателя, посылку получатель видит без имени Санты,
// после раскрытия пункт стирается.
import { describe, it, expect } from 'vitest';
import { and, eq } from 'drizzle-orm';
import { setup, makeGroup } from './helpers';
import { assignments, deliveryPrefs, notifications } from '../src/server/db/schema';
import { deleteAccount } from '../src/server/account/index';

const NAMES = ['Алия', 'Бекзат', 'Дана', 'Ерлан', 'Жанар'];
const POINT = { city: 'Алматы', point: 'Постамат Kaspi, ТРЦ Mega, 1 этаж', note: 'после 18:00' };

async function drawn() {
  const env = await setup();
  const g = await makeGroup(env.app, NAMES);
  const gid = g.group.id;
  // R заранее, до жеребьёвки, указывает пункт выдачи — так и задумано: заполнил при вступлении
  const pairs0 = async () => env.db.select().from(assignments).where(eq(assignments.groupId, gid));
  for (const c of g.clients) expect((await c.put(`/groups/${gid}/delivery/me`, POINT)).status).toBe(200);
  expect((await g.clients[0].post(`/groups/${gid}/draw`)).status).toBe(200);
  const a = (await pairs0())[0];
  const idx = (id: string) => g.users.findIndex((u) => u.id === id);
  const S = idx(a.giverId);
  const R = idx(a.receiverId);
  const X = g.users.map((_, i) => i).find((i) => i !== S && i !== R)!;
  return { ...env, ...g, S, R, X, gid };
}

describe('анонимная доставка', () => {
  it('пункт выдачи получателя видит только его Санта; до жеребьёвки — никто', async () => {
    const env = await setup();
    const g = await makeGroup(env.app, NAMES);
    const gid = g.group.id;
    const put = await g.clients[1].put(`/groups/${gid}/delivery/me`, POINT);
    expect(put.json.mine).toMatchObject(POINT);
    expect((await g.clients[0].get(`/groups/${gid}/delivery`)).json).toEqual({ mine: null, recipient: null, sent: null, incoming: null });
    expect((await g.clients[1].put(`/groups/${gid}/delivery/me`, { city: '', point: 'x' })).status).toBe(400);

    const t = await drawn();
    for (let i = 0; i < NAMES.length; i++) {
      const r = await t.clients[i].get(`/groups/${t.gid}/delivery`);
      expect(r.json.mine).toMatchObject(POINT);
      // у каждого ровно один получатель, и пункт виден только как «recipient» — своего получателя
      expect(r.json.recipient).toMatchObject(POINT);
    }
    // точечно: X не видит ничего о паре S→R (у X свой получатель, посылок нет)
    const x = await t.clients[t.X].get(`/groups/${t.gid}/delivery`);
    expect(x.json.sent).toBeNull();
    expect(x.json.incoming).toBeNull();
  });

  it('посылка: получатель видит место и код без имени Санты; записка чистится; «забрал» стирает код', async () => {
    const t = await drawn();
    const { clients: c, S, R, X, gid, users } = t;
    const sent = await c[S].post(`/groups/${gid}/delivery/parcel`, { place: 'Постамат Kaspi, ТРЦ Mega', code: '482913', note: `С Новым годом! Твой ${NAMES[S]}` });
    expect(sent.status).toBe(200);
    expect((await c[S].get(`/groups/${gid}`)).json.me.bought).toBe(true);
    expect(sent.json.sent).toMatchObject({ place: 'Постамат Kaspi, ТРЦ Mega', code: '482913', receivedAt: null });

    const inc = await c[R].get(`/groups/${gid}/delivery`);
    expect(inc.json.incoming).toMatchObject({ place: 'Постамат Kaspi, ТРЦ Mega', code: '482913' });
    expect(inc.json.incoming.note).not.toContain(NAMES[S]);
    expect(inc.text).not.toContain(users[S].id);
    expect(inc.text).not.toContain(NAMES[S]);
    // третий участник ничего не видит, уведомление пришло только получателю
    expect((await c[X].get(`/groups/${gid}/delivery`)).json.incoming?.code ?? null).not.toBe('482913');
    for (let i = 0; i < NAMES.length; i++) {
      const has = ((await c[i].get('/notifications')).json.items as any[]).some((n) => n.kind === 'parcel');
      expect(has).toBe(i === R);
    }
    // только Санта может отправить посылку своему получателю; получатель «забрал» — повторно без второго уведомления
    expect((await c[R].post(`/groups/${gid}/delivery/received`)).json.incoming).toMatchObject({ code: null });
    expect((await c[R].post(`/groups/${gid}/delivery/received`)).status).toBe(200);
    expect((await c[R].get(`/groups/${gid}`)).json.me.received).toBe(true);
    const got = ((await c[S].get('/notifications')).json.items as any[]).filter((n) => n.kind === 'parcel_got');
    expect(got).toHaveLength(1);
    expect((await c[S].get(`/groups/${gid}/delivery`)).json.sent.receivedAt).not.toBeNull();
    expect((await c[S].post(`/groups/${gid}/delivery/parcel`, { place: 'Другое место' })).status).toBe(409);
  });

  it('без посылки «забрал» — 404; после раскрытия пункты выдачи стёрты, новые не принимаются', async () => {
    const t = await drawn();
    const { clients: c, gid, R, db } = t;
    expect((await c[R].post(`/groups/${gid}/delivery/received`)).status).toBe(404);
    expect((await c[0].post(`/groups/${gid}/reveal/open`, { confirmEarly: true })).status).toBeLessThan(300);
    await c[0].get(`/groups/${gid}`);
    expect(await db.select().from(deliveryPrefs).where(eq(deliveryPrefs.groupId, gid))).toHaveLength(0);
    expect((await c[R].put(`/groups/${gid}/delivery/me`, POINT)).status).toBe(409);
  });

  it('выход из группы и удаление аккаунта стирают пункт выдачи', async () => {
    const env = await setup();
    const g = await makeGroup(env.app, NAMES);
    const gid = g.group.id;
    await g.clients[2].put(`/groups/${gid}/delivery/me`, POINT);
    await g.clients[3].put(`/groups/${gid}/delivery/me`, POINT);
    expect((await g.clients[2].del(`/groups/${gid}/members/${g.users[2].id}`)).status).toBeLessThan(300);
    expect((await g.clients[3].del('/me')).status).toBeLessThan(300);
    expect(await env.db.select().from(deliveryPrefs).where(eq(deliveryPrefs.groupId, gid))).toHaveLength(0);
  });
});

describe('доставка и складчина: краевые состояния (ревью)', () => {
  it('забранную посылку нельзя стереть; ушедшему получателю нельзя отправить и собрать', async () => {
    const t = await drawn();
    const { clients: c, S, R, gid } = t;
    await c[S].post(`/groups/${gid}/delivery/parcel`, { place: 'Постамат', code: '1' });
    await c[R].post(`/groups/${gid}/delivery/received`);
    expect((await c[S].del(`/groups/${gid}/delivery/parcel`)).status).toBe(409);
    expect((await c[R].get(`/groups/${gid}/delivery`)).json.incoming.receivedAt).not.toBeNull();

    const u = await drawn();
    expect((await u.clients[u.R].del('/me')).status).toBeLessThan(300);
    expect((await u.clients[u.S].post(`/groups/${u.gid}/delivery/parcel`, { place: 'Постамат' })).status).toBe(409);
    expect((await u.clients[u.S].post(`/groups/${u.gid}/pools`, { title: 'Плед', target: 1000 })).status).toBe(409);
  });

  it('удалённый Санта: его сбор остаётся на виду (исчезновение выдало бы пару призрак → получатель)', async () => {
    const t = await drawn();
    const { clients: c, S, X, gid } = t;
    const pid = (await c[S].post(`/groups/${gid}/pools`, { title: 'Плед', target: 10000 })).json.pools[0].id;
    expect((await c[X].post(`/groups/${gid}/pools/${pid}/pledge`, { amount: 3000 })).status).toBe(200);
    expect((await c[S].del('/me')).status).toBeLessThan(300);
    const after = (await c[X].get(`/groups/${gid}/pools`)).json.pools;
    expect(after).toHaveLength(1);
    expect(after[0]).toMatchObject({ id: pid, pledged: 3000, mine: false });
  });
});

describe('группа без живых людей', () => {
  it('после жеребьёвки все удалили аккаунты — группа удаляется вместе с ботами', async () => {
    const env = await setup();
    const g = await makeGroup(env.app, NAMES.slice(0, 3));
    expect((await g.clients[0].post(`/groups/${g.group.id}/draw`)).status).toBe(200);
    for (const c of g.clients.slice(0, 2)) expect((await c.del('/me')).status).toBeLessThan(300);
    const { groups } = await import('../src/server/db/schema');
    expect(await env.db.select().from(groups).where(eq(groups.id, g.group.id))).toHaveLength(1);
    expect((await g.clients[2].del('/me')).status).toBeLessThan(300);
    expect(await env.db.select().from(groups).where(eq(groups.id, g.group.id))).toHaveLength(0);
  });
});

describe('доставка: раунд атак №27', () => {
  it('после раскрытия Санта не может отозвать ещё не забранную посылку', async () => {
    const { clients: c, gid, S, R } = await drawn();
    expect((await c[S].post(`/groups/${gid}/delivery/parcel`, { place: 'Постамат', code: '77' })).status).toBe(200);
    expect((await c[0].post(`/groups/${gid}/reveal/open`, { confirmEarly: true })).status).toBeLessThan(300);
    expect((await c[S].del(`/groups/${gid}/delivery/parcel`)).status).toBe(409);
    expect((await c[R].get(`/groups/${gid}/delivery`)).json.incoming).toMatchObject({ place: 'Постамат', code: '77' });
  });

  it('ушедшему Санте уведомление «посылку забрали» не пишется', async () => {
    const { clients: c, gid, S, R, db, users } = await drawn();
    expect((await c[S].post(`/groups/${gid}/delivery/parcel`, { place: 'Постамат', code: '5' })).status).toBe(200);
    await deleteAccount(db, users[S].id);
    expect((await c[R].post(`/groups/${gid}/delivery/received`)).status).toBe(200);
    const got = await db.select().from(notifications).where(and(eq(notifications.userId, users[S].id), eq(notifications.kind, 'parcel_got')));
    expect(got).toHaveLength(0);
  });
});
