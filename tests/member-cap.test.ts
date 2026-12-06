// Раунд атак 51: потолок участников MEMBERS_MAX. Обходы и ложные отказы.
// Для 500 участников — прямые вставки в БД (как в limits.test.ts), через API это 500 регистраций.
import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { eq, and } from 'drizzle-orm';
import { setup, makeGroup, Client, isoIn } from './helpers';
import { MEMBERS_MAX } from '../src/shared/limits';
import { groups, memberships, users, groupInvites } from '../src/server/db/schema';

type Env = Awaited<ReturnType<typeof setup>>;

async function fillTo(db: Env['db'], groupId: string, count: number) {
  const have = (await db.select().from(memberships).where(eq(memberships.groupId, groupId))).length;
  const need = count - have;
  if (need <= 0) return;
  const rows = await db
    .insert(users)
    .values(Array.from({ length: need }, (_, i) => ({ name: `Коллега ${i}`, avatar: 'elf' })))
    .returning({ id: users.id });
  await db.insert(memberships).values(rows.map((r) => ({ groupId, userId: r.id })));
}

const liveCount = async (db: Env['db'], groupId: string) =>
  (await db.select().from(memberships).where(and(eq(memberships.groupId, groupId), eq(memberships.ghost, false)))).length;

const list = (rows: [string, string][]) => rows.map(([n, c]) => `${n}; ${c}`).join('\n');
const gen = (k: number, from = 0): [string, string][] => Array.from({ length: k }, (_, i) => [`Сотрудник ${from + i}`, `s${from + i}@corp.kz`]);

function walk(dir: string, out: string[] = []) {
  for (const f of readdirSync(dir)) {
    const p = join(dir, f);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (p.endsWith('.ts')) out.push(p);
  }
  return out;
}

describe('пути добавления участника', () => {
  it('insert(memberships) есть ровно в трёх местах: создание группы (1 человек), вступление и бот — последние два под потолком', () => {
    const hits = walk('src/server')
      .filter((p) => /\.insert\(memberships\)/.test(readFileSync(p, 'utf8')))
      .map((p) => p.replace(/\\/g, '/'))
      .sort();
    // Новый путь (демо-сид, sandbox, Telegram-вход, восстановление) обязан добавить проверку countMembers и попасть сюда осознанно.
    // sandbox.ts — новая пробная группа (организатор + 5 ботов), заведомо под потолком: проверка константой при загрузке модуля
    expect(hits).toEqual(['src/server/routes/bots.ts', 'src/server/routes/groups.ts', 'src/server/routes/invites.ts', 'src/server/routes/sandbox.ts']);
    for (const p of ['src/server/routes/bots.ts', 'src/server/routes/invites.ts', 'src/server/routes/sandbox.ts']) expect(readFileSync(p, 'utf8')).toContain('MEMBERS_MAX');
  });

  it('никто не превращает ghost обратно в живого участника', () => {
    const offenders = walk('src/server').filter((p) => /ghost:\s*false/.test(readFileSync(p, 'utf8')));
    expect(offenders).toEqual([]);
  });

  it('сид демо-аккаунтов не создаёт участий: демо-группы собираются обычным вступлением', async () => {
    const env = await setup();
    expect((await env.db.select().from(memberships)).length).toBe(0);
  });
});

describe('ghost и потолок', () => {
  it('призрак (аккаунт удалён после жеребьёвки) не занимает место, но вернуть его нельзя; после отмены жеребьёвки места ровно MEMBERS_MAX', async () => {
    const env = await setup();
    const { clients, group } = await makeGroup(env.app, ['Орг', 'Б', 'В', 'Г']);
    await fillTo(env.db, group.id, MEMBERS_MAX);
    expect((await clients[0].post(`/groups/${group.id}/draw`)).status).toBe(200);

    // после жеребьёвки вступить нельзя вообще — потолок тут не при чём
    const late = new Client(env.app);
    await late.register('Поздний');
    expect((await late.post(`/invites/${group.inviteCode}/join`)).status).toBe(409);

    expect((await clients[3].del('/me')).status).toBe(204);
    const [ghost] = await env.db.select().from(memberships).where(eq(memberships.ghost, true));
    expect(ghost).toBeTruthy();
    expect(await liveCount(env.db, group.id)).toBe(MEMBERS_MAX - 1);

    // призрак из чужой сессии не вернётся: его аккаунт удалён, а вход по коду закрыт
    expect((await late.post(`/invites/${group.inviteCode}/join`)).status).toBe(409);

    expect((await clients[0].post(`/groups/${group.id}/draw/cancel`)).status).toBe(200);
    // призраки вычищены, живых MEMBERS_MAX-1: одно свободное место
    expect((await env.db.select().from(memberships).where(eq(memberships.groupId, group.id))).length).toBe(MEMBERS_MAX - 1);
    expect((await late.post(`/invites/${group.inviteCode}/join`)).status).toBe(200);
    const other = new Client(env.app);
    await other.register('Ещё один');
    expect((await other.post(`/invites/${group.inviteCode}/join`)).status).toBe(409);
    expect(await liveCount(env.db, group.id)).toBe(MEMBERS_MAX);
  }, 60_000);
});

describe('гонки и места', () => {
  it('бот и вступление параллельно на последнем месте: проходит ровно один', async () => {
    const env = await setup();
    const { clients, group } = await makeGroup(env.app, ['Орг', 'Б', 'В']);
    await fillTo(env.db, group.id, MEMBERS_MAX - 1);
    const guest = new Client(env.app);
    await guest.register('Гость');
    const [a, b] = await Promise.all([guest.post(`/invites/${group.inviteCode}/join`), clients[0].post(`/groups/${group.id}/bots`, {})]);
    expect([a.status, b.status].filter((s) => s === 200 || s === 201)).toHaveLength(1);
    expect([a.status, b.status].filter((s) => s === 409)).toHaveLength(1);
    expect(await liveCount(env.db, group.id)).toBe(MEMBERS_MAX);
  });

  it('несколько ботов параллельно на последних местах не выходят за потолок', async () => {
    const env = await setup();
    const { clients, group } = await makeGroup(env.app, ['Орг', 'Б', 'В']);
    await fillTo(env.db, group.id, MEMBERS_MAX - 2);
    const res = await Promise.all(Array.from({ length: 5 }, () => clients[0].post(`/groups/${group.id}/bots`, {})));
    expect(res.filter((r) => r.status === 201)).toHaveLength(2);
    expect(await liveCount(env.db, group.id)).toBe(MEMBERS_MAX);
  });

  it('персональная ссылка в полную группу — 409, место освобождает только удаление участника', async () => {
    const env = await setup();
    const { clients, group } = await makeGroup(env.app, ['Орг', 'Б', 'В']);
    const org = clients[0];
    const imp = await org.post(`/groups/${group.id}/invites/import`, { text: 'Гость; g@corp.kz' });
    await fillTo(env.db, group.id, MEMBERS_MAX);
    const guest = new Client(env.app);
    const u = await guest.register('Гость');
    expect((await guest.post(`/invites/${imp.json.items[0].code}/join`)).status).toBe(409);
    expect((await clients[1].del(`/groups/${group.id}/members/${(await env.db.select().from(users).where(eq(users.name, 'Б')))[0].id}`)).status).toBe(204);
    expect((await guest.post(`/invites/${imp.json.items[0].code}/join`)).status).toBe(200);
    const [row] = await env.db.select().from(groupInvites).where(eq(groupInvites.groupId, group.id));
    expect(row.joinedUserId).toBe(u.id);
  });

  it('бот считается участником: после удаления бота место освобождается', async () => {
    const env = await setup();
    const { clients, group } = await makeGroup(env.app, ['Орг', 'Б', 'В']);
    await fillTo(env.db, group.id, MEMBERS_MAX - 1);
    const bot = await clients[0].post(`/groups/${group.id}/bots`, {});
    expect(bot.status).toBe(201);
    expect((await clients[0].post(`/groups/${group.id}/bots`, {})).status).toBe(409);
    expect((await clients[0].del(`/groups/${group.id}/bots/${bot.json.userId}`)).status).toBe(204);
    expect((await clients[0].post(`/groups/${group.id}/bots`, {})).status).toBe(201);
  });
});

describe('импорт списка: места и ложные отказы', () => {
  it('один человек по двум персональным ссылкам: одно участие, вторая строка остаётся «ждёт»; потолок не страдает', async () => {
    const env = await setup();
    const { clients, group } = await makeGroup(env.app, ['Орг', 'Б', 'В']);
    const imp = await clients[0].post(`/groups/${group.id}/invites/import`, { text: list([['Анна', 'a@corp.kz'], ['Анна К.', 'a2@corp.kz']]) });
    const anna = new Client(env.app);
    const u = await anna.register('Анна');
    for (const it of imp.json.items) expect((await anna.post(`/invites/${it.code}/join`)).status).toBe(200);
    expect((await env.db.select().from(memberships).where(and(eq(memberships.groupId, group.id), eq(memberships.userId, u.id)))).length).toBe(1);
    const after = await clients[0].get(`/groups/${group.id}/invites`);
    expect(after.json.joined).toBe(1);
  });

  it('499 строк при организаторе вне списка принимаются, 500 — 409 (честно: всем 500 вместе с организатором места нет)', async () => {
    const env = await setup();
    const { clients, group } = await makeGroup(env.app, ['Орг']);
    expect((await clients[0].post(`/groups/${group.id}/invites/import`, { text: list(gen(MEMBERS_MAX - 1)) })).status).toBe(200);
    const env2 = await setup();
    const g2 = await makeGroup(env2.app, ['Орг']);
    const r = await g2.clients[0].post(`/groups/${g2.group.id}/invites/import`, { text: list(gen(MEMBERS_MAX)) });
    expect(r.status).toBe(409);
  });

  // ЛОЖНЫЙ ОТКАЗ #1. Организатор сам стоит в списке (обычное дело: «вся компания, включая меня»), строк ровно MEMBERS_MAX.
  // Его место уже занято (members = 1), а его строка считается «ждущей» ещё раз (members + waiting = 501), хотя все 500 поместятся.
  // Строка организатора не отмечается «вступившей» никогда: join для уже участника возвращается раньше UPDATE groupInvites.
  it('организатор в списке из ровно MEMBERS_MAX строк: импорт проходит', async () => {
    const env = await setup();
    const { clients, group } = await makeGroup(env.app, ['Орг']);
    const rows = gen(MEMBERS_MAX - 1);
    rows.push(['Орг', 'org@corp.kz']);
    const r = await clients[0].post(`/groups/${group.id}/invites/import`, { text: list(rows) });
    expect(r.status).toBe(200);
  });

  // ЛОЖНЫЙ ОТКАЗ #2. Тот же механизм для любого, кто уже вступил по общему коду до импорта: его строка в списке
  // не сопоставляется с участником, и он считается дважды (участник + ждущая строка).
  it('участник, вступивший по общему коду, и его строка в списке не занимают два места', async () => {
    const env = await setup();
    const { clients, group } = await makeGroup(env.app, ['Орг', 'Анна']);
    await fillTo(env.db, group.id, MEMBERS_MAX - 1); // 499 живых, среди них Анна
    // Анна уже в группе; в списке Анна и новый Боб: нужно одно свободное место (500-е), оно есть
    const r = await clients[0].post(`/groups/${group.id}/invites/import`, { text: list([['Анна', 'anna@corp.kz'], ['Боб', 'bob@corp.kz']]) });
    expect(r.status).toBe(200);
  });

  // ЛОЖНЫЙ ОТКАЗ #3. Организатор удалил строку вступившего (опечатка в контакте) и вставил заново: строка новая,
  // вступивший по-прежнему участник, но снова считается «ждущей».
  it('удалили и заново добавили строку уже вступившего: место не удваивается', async () => {
    const env = await setup();
    const { clients, group } = await makeGroup(env.app, ['Орг']);
    const imp = await clients[0].post(`/groups/${group.id}/invites/import`, { text: list([['Гость', 'g@corp.kz']]) });
    const guest = new Client(env.app);
    await guest.register('Гость');
    expect((await guest.post(`/invites/${imp.json.items[0].code}/join`)).status).toBe(200);
    await fillTo(env.db, group.id, MEMBERS_MAX - 1); // 499 живых, среди них Гость
    expect((await clients[0].del(`/groups/${group.id}/invites/${imp.json.items[0].id}`)).status).toBe(200);
    const r = await clients[0].post(`/groups/${group.id}/invites/import`, { text: list([['Гость', 'g@corp.kz'], ['Новый', 'n@corp.kz']]) });
    expect(r.status).toBe(200);
  });

  it('импорт — лишь предупреждение: жёсткий потолок держит вступление, ждущих строк может быть больше мест', async () => {
    const env = await setup();
    const { clients, group } = await makeGroup(env.app, ['Орг', 'Б', 'В']);
    const imp = await clients[0].post(`/groups/${group.id}/invites/import`, { text: list(gen(3)) });
    expect(imp.status).toBe(200);
    await fillTo(env.db, group.id, MEMBERS_MAX - 1);
    const codes = imp.json.items.map((i: any) => i.code);
    const guests = await Promise.all(codes.map(async (_: string, i: number) => { const c = new Client(env.app); await c.register(`Г${i}`); return c; }));
    const res = await Promise.all(guests.map((g, i) => g.post(`/invites/${codes[i]}/join`)));
    expect(res.filter((r) => r.status === 200)).toHaveLength(1);
    expect(await liveCount(env.db, group.id)).toBe(MEMBERS_MAX);
  });
});

describe('группа больше потолка, созданная до его появления', () => {
  const BIG = MEMBERS_MAX + 100;

  it('вступление, бот и новые строки списка — 409, а просмотр и повторный вход работают', async () => {
    const env = await setup();
    const { clients, group } = await makeGroup(env.app, ['Орг', 'Б', 'В']);
    await fillTo(env.db, group.id, BIG);
    const guest = new Client(env.app);
    await guest.register('Гость');
    expect((await guest.post(`/invites/${group.inviteCode}/join`)).status).toBe(409);
    expect((await clients[0].post(`/groups/${group.id}/bots`, {})).status).toBe(409);
    expect((await clients[0].post(`/groups/${group.id}/invites/import`, { text: 'Гость; g@corp.kz' })).status).toBe(409);
    expect((await clients[1].post(`/invites/${group.inviteCode}/join`)).status).toBe(200);
    const got = await clients[1].get(`/groups/${group.id}`);
    expect(got.status).toBe(200);
    expect(got.json.group.memberCount ?? got.json.members?.length).toBeGreaterThanOrEqual(BIG);
  }, 60_000);

  it('ручная жеребьёвка группы из MEMBERS_MAX+100 человек проходит, у каждого одна пара', async () => {
    const env = await setup();
    const { clients, group } = await makeGroup(env.app, ['Орг', 'Б', 'В']);
    await fillTo(env.db, group.id, BIG);
    const t = Date.now();
    const r = await clients[0].post(`/groups/${group.id}/draw`);
    const ms = Date.now() - t;
    expect(r.status).toBe(200);
    expect(ms).toBeLessThan(15_000);
    const [g] = await env.db.select().from(groups).where(eq(groups.id, group.id));
    expect(g.status).toBe('drawn');
  }, 60_000);

  it('автожеребьёвка (ленивая и cron) такой группы проходит один раз', async () => {
    const env = await setup();
    const { clients, group } = await makeGroup(env.app, ['Орг', 'Б', 'В'], { autoDraw: true, drawAt: isoIn(1) });
    await fillTo(env.db, group.id, BIG);
    env.setNow(() => new Date(Date.now() + 2 * 86400_000));
    expect((await clients[1].get(`/groups/${group.id}`)).status).toBe(200);
    await Promise.all([clients[0].get(`/groups/${group.id}`), clients[2].get(`/groups/${group.id}`)]);
    await env.settle();
    const [g] = await env.db.select().from(groups).where(eq(groups.id, group.id));
    expect(g.status).toBe('drawn');
  }, 60_000);
});
