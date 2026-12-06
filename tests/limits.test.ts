// Потолок участников и ленивая автожеребьёвка без ожидания в запросе участника.
import { describe, it, expect } from 'vitest';
import { eq } from 'drizzle-orm';
import { setup, makeGroup, Client, isoIn } from './helpers';
import { MEMBERS_MAX } from '../src/shared/limits';
import { groups, memberships, users } from '../src/server/db/schema';

/** Добивает группу до count участников прямо в базе: через API это 500 регистраций. */
async function fillTo(db: Awaited<ReturnType<typeof setup>>['db'], groupId: string, count: number) {
  const have = (await db.select().from(memberships).where(eq(memberships.groupId, groupId))).length;
  const need = count - have;
  if (need <= 0) return;
  const rows = await db
    .insert(users)
    .values(Array.from({ length: need }, (_, i) => ({ name: `Коллега ${i}`, avatar: 'elf' })))
    .returning({ id: users.id });
  await db.insert(memberships).values(rows.map((r) => ({ groupId, userId: r.id })));
}

describe('потолок участников', () => {
  it(`вступление по коду: ${MEMBERS_MAX}-й проходит, следующий — 409 с понятной ошибкой`, async () => {
    const env = await setup();
    const { group } = await makeGroup(env.app, ['Орг', 'Б', 'В']);
    await fillTo(env.db, group.id, MEMBERS_MAX - 1);

    const last = new Client(env.app);
    await last.register('Последний');
    expect((await last.post(`/invites/${group.inviteCode}/join`)).status).toBe(200);

    const extra = new Client(env.app);
    await extra.register('Лишний');
    const r = await extra.post(`/invites/${group.inviteCode}/join`);
    expect(r.status).toBe(409);
    expect(r.json.error.message).toContain(String(MEMBERS_MAX));
    // уже вступивший по-прежнему заходит повторно (идемпотентно), а не упирается в потолок
    expect((await last.post(`/invites/${group.inviteCode}/join`)).status).toBe(200);
  });

  it('параллельные вступления не проскакивают за потолок', async () => {
    const env = await setup();
    const { group } = await makeGroup(env.app, ['Орг', 'Б', 'В']);
    await fillTo(env.db, group.id, MEMBERS_MAX - 2);
    const crowd = Array.from({ length: 6 }, (_, i) => new Client(env.app, `c${i}`));
    for (const c of crowd) await c.register(c.label);
    const res = await Promise.all(crowd.map((c) => c.post(`/invites/${group.inviteCode}/join`)));
    expect(res.filter((r) => r.status === 200)).toHaveLength(2);
    expect(res.filter((r) => r.status === 409)).toHaveLength(4);
    expect((await env.db.select().from(memberships).where(eq(memberships.groupId, group.id))).length).toBe(MEMBERS_MAX);
  });

  it('импорт списка: не принимает строк больше, чем осталось мест; уже вступившие по списку места не занимают дважды', async () => {
    const env = await setup();
    const { clients, group } = await makeGroup(env.app, ['Орг', 'Б', 'В']);
    const org = clients[0];
    await fillTo(env.db, group.id, MEMBERS_MAX - 10);
    const list = (k: number, from = 0) => Array.from({ length: k }, (_, i) => `Сотрудник ${from + i}; s${from + i}@corp.kz`).join('\n');

    const tooMany = await org.post(`/groups/${group.id}/invites/import`, { text: list(11) });
    expect(tooMany.status).toBe(409);
    expect(tooMany.json.error.message).toContain(String(MEMBERS_MAX));

    const ok = await org.post(`/groups/${group.id}/invites/import`, { text: list(10) });
    expect(ok.status).toBe(200);
    // один вступил по персональной ссылке — он теперь участник, а свободных мест по-прежнему 0
    const guest = new Client(env.app);
    await guest.register('Сотрудник 0');
    expect((await guest.post(`/invites/${ok.json.items[0].code}/join`)).status).toBe(200);
    expect((await org.post(`/groups/${group.id}/invites/import`, { text: list(1, 100) })).status).toBe(409);
    // повторная вставка тех же строк ничего не добавляет и не падает
    expect((await org.post(`/groups/${group.id}/invites/import`, { text: list(10) })).status).toBe(200);
  });

  it('бот не добавляется в полную группу', async () => {
    const env = await setup();
    const { clients, group } = await makeGroup(env.app, ['Орг', 'Б', 'В']);
    await fillTo(env.db, group.id, MEMBERS_MAX);
    const r = await clients[0].post(`/groups/${group.id}/bots`, {});
    expect(r.status).toBe(409);
    expect(r.json.error.message).toContain(String(MEMBERS_MAX));
  });
});

describe('ленивая автожеребьёвка', () => {
  it('GET группы не ждёт жеребьёвку: она идёт после ответа и проходит один раз', async () => {
    const env = await setup();
    const { clients, group } = await makeGroup(env.app, ['А', 'Б', 'В'], { autoDraw: true, drawAt: isoIn(1) });
    env.setNow(() => new Date(Date.now() + 2 * 86400_000));

    // ответ отдаётся до жеребьёвки: группа ещё открыта, хотя дата прошла
    const first = await clients[1].get(`/groups/${group.id}`);
    expect(first.status).toBe(200);
    expect(first.json.group.status).toBe('open');
    // параллельные GET от других участников — не повод для второй жеребьёвки
    await Promise.all([clients[0].get(`/groups/${group.id}`), clients[2].get(`/groups/${group.id}`)]);

    await env.settle();
    const [g] = await env.db.select().from(groups).where(eq(groups.id, group.id));
    expect(g.status).toBe('drawn');
    expect((await clients[1].get(`/groups/${group.id}`)).json.group.status).toBe('drawn');
    expect((await clients[1].get(`/groups/${group.id}/recipient`)).status).toBe(200);
  });
});
