// ADR-44: даритель до раскрытия не знает, кому дарит. Вишлист, опросник и чат — есть; имени, аватара и id получателя — нет.
// Проверяем API целиком: /recipient, складчину, уведомления о чате и о сборе. После раскрытия имя появляется.
import { describe, it, expect } from 'vitest';
import { setup, makeGroup } from './helpers';

const NAMES = ['Алия', 'Бекзат', 'Дана', 'Ерлан'];

async function drawn() {
  const env = await setup();
  const g = await makeGroup(env.app, NAMES);
  // в комментарии к желанию каждый упоминает своё имя — Санта не должен его увидеть
  for (const [i, c] of g.clients.entries()) {
    await c.post(`/groups/${g.group.id}/wishlist/items`, { title: 'Хотелка', comment: `Подпишите для ${NAMES[i]}` });
    await c.put(`/groups/${g.group.id}/wishlist/meta`, { dontGift: 'носки', sizes: 'M' });
  }
  expect((await g.clients[0].post(`/groups/${g.group.id}/draw`)).status).toBe(200);
  const recName = (await g.clients[0].recipientName(g.group.id))!;
  const recIdx = NAMES.indexOf(recName);
  return { ...env, ...g, recName, recIdx };
}

describe('ADR-44: получатель анонимен для дарителя до раскрытия', () => {
  it('/recipient до раскрытия: без имени, аватара и id; вишлист и «не дарить» есть; после раскрытия — имя', async () => {
    const { clients, users, group } = await drawn();
    for (const c of clients) {
      const r = await c.get(`/groups/${group.id}/recipient`);
      expect(r.status).toBe(200);
      expect(r.json).toMatchObject({ name: '', avatar: 'gift', hidden: true, gone: false });
      expect(r.json.wishlist.items[0].title).toBe('Хотелка');
      expect(r.json.wishlist.dontGift).toBe('носки');
      expect(r.json.wishlist.sizes).toBe('M');
      for (const n of NAMES) expect(r.text).not.toContain(n);
      for (const u of users) expect(r.text).not.toContain(u.id);
      expect(r.json.wishlist.items[0].comment).toContain('▒▒▒');
    }
    expect((await clients[0].post(`/groups/${group.id}/reveal/open`, { confirmEarly: true })).status).toBe(204);
    for (const c of clients) {
      const r = await c.get(`/groups/${group.id}/recipient`);
      expect(r.json.hidden).toBe(false);
      expect(r.json.name).toBe(await c.recipientName(group.id));
    }
  });

  it('ответ получателя в чате: уведомление Санте без имени получателя', async () => {
    const { clients, group, recName, recIdx } = await drawn();
    expect((await clients[0].post(`/groups/${group.id}/chat/recipient`, { text: 'Привет! Какой цвет любишь?' })).status).toBe(201);
    expect((await clients[recIdx].post(`/groups/${group.id}/chat/santa`, { text: 'Зелёный' })).status).toBe(201);
    const items = (await clients[0].get('/notifications')).json.items as { kind: string; title: string; body: string }[];
    const msg = items.find((n) => n.kind === 'message');
    expect(msg).toBeTruthy();
    expect(msg!.title).toBe('Ваш получатель ответил(а)');
    for (const n of items) expect(n.title + n.body).not.toContain(recName);
  });

  it('складчина: ведущий (Санта) не видит имени получателя ни в списке, ни в уведомлении; остальные — видят', async () => {
    const { clients, group, recName, recIdx } = await drawn();
    const made = await clients[0].post(`/groups/${group.id}/pools`, { title: 'Наушники', target: 30000 });
    expect(made.status).toBe(201);
    const mine = made.json.pools.find((p: { mine: boolean }) => p.mine);
    expect(mine.receiver).toEqual({ name: '', avatar: 'gift', hidden: true });
    expect(made.text).not.toContain(recName);
    const list = await clients[0].get(`/groups/${group.id}/pools`);
    expect(list.text).not.toContain(recName);
    const notes = (await clients[0].get('/notifications')).json.items as { kind: string; title: string; body: string }[];
    const pool = notes.find((n) => n.kind === 'pool')!;
    expect(pool.body).toContain('вашего получателя');
    expect(pool.body).not.toContain(recName);
    // третий участник (не Санта и не получатель) видит, для кого сбор
    const other = clients.findIndex((_, i) => i !== 0 && i !== recIdx);
    const theirs = await clients[other].get(`/groups/${group.id}/pools`);
    expect(theirs.json.pools[0].receiver.name).toBe(recName);
  });
});
