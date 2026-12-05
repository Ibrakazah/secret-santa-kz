// «Угадай Санту» (ADR-43): догадки до раскрытия не выдают пар, итог — только после раскрытия.
import { describe, it, expect } from 'vitest';
import { setup, makeGroup } from './helpers';

async function drawn(n = 4) {
  const env = await setup();
  const names = ['Алия', 'Бекзат', 'Дана', 'Ерлан', 'Жанар'].slice(0, n);
  const g = await makeGroup(env.app, names);
  expect((await g.clients[0].post(`/groups/${g.group.id}/draw`)).status).toBe(200);
  return { ...env, ...g, names };
}

describe('Угадай Санту', () => {
  it('до жеребьёвки гадать нельзя; варианты — все живые люди, кроме меня, и не зависят от пар', async () => {
    const env = await setup();
    const g = await makeGroup(env.app, ['А', 'Б', 'В']);
    expect((await g.clients[1].put(`/groups/${g.group.id}/guess`, { userId: g.users[0].id })).status).toBe(409);
    expect((await g.clients[0].post(`/groups/${g.group.id}/draw`)).status).toBe(200);
    for (let i = 0; i < 3; i++) {
      const s = (await g.clients[i].get(`/groups/${g.group.id}/guess`)).json;
      expect(s.open).toBe(true);
      expect(s.options.map((o: { userId: string }) => o.userId).sort()).toEqual(g.users.filter((_, j) => j !== i).map((u) => u.id).sort());
    }
  });

  it('ответ на верную и неверную догадку одинаков по форме; чужие догадки не видны, только агрегат', async () => {
    const { clients, users, group } = await drawn(4);
    const right = (await clients[1].put(`/groups/${group.id}/guess`, { userId: users[0].id })).json;
    const other = (await clients[1].put(`/groups/${group.id}/guess`, { userId: users[2].id })).json;
    expect(Object.keys(right).sort()).toEqual(Object.keys(other).sort());
    expect({ ...right, mine: null }).toEqual({ ...other, mine: null });
    expect(other).toMatchObject({ mine: users[2].id, guessed: 1, total: 4 });
    const seen = (await clients[3].get(`/groups/${group.id}/guess`)).json;
    expect(seen).toMatchObject({ mine: null, guessed: 1, total: 4 });
    expect(JSON.stringify(seen)).not.toContain('"mine":"');
    // нельзя себя и постороннего
    expect((await clients[1].put(`/groups/${group.id}/guess`, { userId: users[1].id })).status).toBe(400);
    expect((await clients[1].put(`/groups/${group.id}/guess`, { userId: '00000000-0000-4000-8000-000000000000' })).status).toBe(400);
  });

  it('после раскрытия у каждой пары видно, кого называл получатель и угадал ли; менять поздно', async () => {
    const { clients, users, group, names } = await drawn(4);
    // каждый называет первого по алфавиту другого участника
    for (let i = 0; i < 4; i++) {
      const target = users[(i + 1) % 4].id;
      expect((await clients[i].put(`/groups/${group.id}/guess`, { userId: target })).status).toBe(200);
    }
    expect((await clients[0].post(`/groups/${group.id}/reveal/open`, { confirmEarly: true })).status).toBe(204);
    const rv = (await clients[2].get(`/groups/${group.id}/reveal`)).json;
    let right = 0;
    for (const p of rv.pairs) {
      const ri = names.indexOf(p.receiver.name);
      const guessedName = names[(ri + 1) % 4];
      expect(p.guess).toMatchObject({ name: guessedName, right: guessedName === p.giver.name });
      if (p.guess.right) right++;
    }
    expect(rv.guesses).toEqual({ guessed: 4, right });
    expect((await clients[1].put(`/groups/${group.id}/guess`, { userId: users[0].id })).status).toBe(409);
  });

  it('отмена жеребьёвки стирает догадки; удаление аккаунта стирает догадку автора', async () => {
    const { clients, users, group } = await drawn(4);
    await clients[1].put(`/groups/${group.id}/guess`, { userId: users[0].id });
    await clients[2].put(`/groups/${group.id}/guess`, { userId: users[0].id });
    expect((await clients[3].get(`/groups/${group.id}/guess`)).json.guessed).toBe(2);
    expect((await clients[2].del('/me')).status).toBeLessThan(300);
    expect((await clients[3].get(`/groups/${group.id}/guess`)).json).toMatchObject({ guessed: 1, total: 3 });
    expect((await clients[0].post(`/groups/${group.id}/draw/cancel`)).status).toBeLessThan(300);
    expect((await clients[3].get(`/groups/${group.id}/guess`)).json).toMatchObject({ open: false, guessed: 0 });
  });

  it('посторонний — 404', async () => {
    const { app, group, users } = await drawn(3);
    const { clients: other } = await makeGroup(app, ['Х', 'Y', 'Z']);
    expect((await other[0].get(`/groups/${group.id}/guess`)).status).toBe(404);
    expect((await other[0].put(`/groups/${group.id}/guess`, { userId: users[0].id })).status).toBe(404);
  });
  it('атака №11: удаление аккаунта после раскрытия не переписывает итог; ушедший адресат догадки не в счёте «гадают»', async () => {
    const { clients, users, group } = await drawn(4);
    for (let i = 0; i < 4; i++) expect((await clients[i].put(`/groups/${group.id}/guess`, { userId: users[(i + 1) % 4].id })).status).toBe(200);
    expect((await clients[0].post(`/groups/${group.id}/reveal/open`, { confirmEarly: true })).status).toBe(204);
    const before = (await clients[1].get(`/groups/${group.id}/reveal`)).json.guesses;
    expect(before.guessed).toBe(4);
    expect((await clients[3].del('/me')).status).toBeLessThan(300);
    const after = (await clients[1].get(`/groups/${group.id}/reveal`)).json;
    expect(after.guesses).toEqual(before);
    expect(after.pairs.every((p: { guess: unknown }) => p.guess)).toBe(true);

    // до раскрытия: Б назвал В, В удалил аккаунт — Б больше не считается «гадающим»
    const t = await drawn(4);
    expect((await t.clients[1].put(`/groups/${t.group.id}/guess`, { userId: t.users[2].id })).json.guessed).toBe(1);
    expect((await t.clients[2].del('/me')).status).toBeLessThan(300);
    expect((await t.clients[0].get(`/groups/${t.group.id}/guess`)).json).toMatchObject({ guessed: 0, total: 3 });
  });

  it('атака №11: лимит смен догадки — 60 в час (ключ — пользователь и группа)', async () => {
    const { clients, users, group } = await drawn(3);
    for (let k = 0; k < 60; k++) expect((await clients[1].put(`/groups/${group.id}/guess`, { userId: k % 2 ? users[0].id : null })).status).toBe(200);
    expect((await clients[1].put(`/groups/${group.id}/guess`, { userId: users[0].id })).status).toBe(429);
  });
  it('проход жюри: у пар, где получатель — бот, поля guess нет (бот не гадает); у людей без догадки — null', async () => {
    const env = await setup();
    const g = await makeGroup(env.app, ['Алия', 'Бекзат']);
    for (let k = 0; k < 2; k++) expect((await g.clients[0].post(`/groups/${g.group.id}/bots`, {})).status).toBe(201);
    expect((await g.clients[0].post(`/groups/${g.group.id}/draw`)).status).toBe(200);
    expect((await g.clients[0].post(`/groups/${g.group.id}/reveal/open`, { confirmEarly: true })).status).toBe(204);
    const rv = (await g.clients[0].get(`/groups/${g.group.id}/reveal`)).json;
    for (const p of rv.pairs) {
      if (['Алия', 'Бекзат'].includes(p.receiver.name)) expect(p.guess).toBeNull();
      else expect('guess' in p).toBe(false);
    }
  });
});
