// Доказательства к пунктам ТЗ, у которых не было отдельной проверки, и регрессии по 10 раундам атак (6–7.12).
import { describe, it, expect } from 'vitest';
import { setup, makeGroup, Client, isoIn, dateIn } from './helpers';

describe('ТЗ: профиль с именем и аватаром', () => {
  it('смена имени и аватара видна другому участнику группы', async () => {
    const { app } = await setup();
    const { clients, group } = await makeGroup(app, ['Алия', 'Бекзат', 'Дана']);
    expect((await clients[1].patch('/me', { name: 'Бекзат Н.', avatar: 'owl' })).status).toBe(200);
    const members = (await clients[0].get(`/groups/${group.id}`)).json.members as { name: string; avatar: string }[];
    expect(members.find((m) => m.name === 'Бекзат Н.')?.avatar).toBe('owl');
  });
});

describe('ТЗ: уведомления о жеребьёвке и новом сообщении', () => {
  it('после жеребьёвки уведомление получает каждый; сообщение в чате — только адресат', async () => {
    const { app } = await setup();
    const { clients, group } = await makeGroup(app, ['Алия', 'Бекзат', 'Дана', 'Ерлан']);
    expect((await clients[0].post(`/groups/${group.id}/draw`)).status).toBe(200);
    for (const c of clients) {
      const kinds = ((await c.get('/notifications')).json.items as { kind: string }[]).map((n) => n.kind);
      expect(kinds).toContain('drawn');
    }
    // Алия пишет своему получателю
    const rec = (await clients[0].get(`/groups/${group.id}/recipient`)).json;
    const recName: string = rec?.receiver?.name ?? rec?.name ?? rec?.recipient?.name;
    expect((await clients[0].post(`/groups/${group.id}/chat/recipient`, { text: 'Привет! Какой цвет любишь?' })).status).toBe(201);
    const names = ['Алия', 'Бекзат', 'Дана', 'Ерлан'];
    for (let i = 1; i < clients.length; i++) {
      const kinds = ((await clients[i].get('/notifications')).json.items as { kind: string }[]).map((n) => n.kind);
      expect(kinds.includes('message')).toBe(names[i] === recName);
    }
  });
});

describe('регрессии по атакам', () => {
  it('нулевой байт в тексте — не 500: вырезается до проверки', async () => {
    const { app } = await setup();
    const c = new Client(app, 'A');
    const r = await c.post('/auth/mock-register', { name: 'a\u0000b', avatar: 'elf' });
    expect(r.status).toBe(200);
    expect(r.json.name).toBe('ab');
    const g = await c.post('/groups', { name: 'G\u0000', budget: 1000, currency: 'KZT', drawAt: isoIn(1), exchangeDate: dateIn(3), tz: 'Asia/Almaty', autoDraw: false });
    expect(g.status).toBe(201);
  });

  it('ссылка с userinfo (google.com@evil.com) и с пробелом/кавычкой отклоняется', async () => {
    const { app } = await setup();
    const { clients, group } = await makeGroup(app, ['A', 'B', 'C']);
    for (const url of ['https://google.com@evil.com/', 'https://a.b/ "onmouseover=x']) {
      expect((await clients[0].post(`/groups/${group.id}/wishlist/items`, { title: 't', url })).status).toBe(400);
    }
    expect((await clients[0].post(`/groups/${group.id}/wishlist/items`, { title: 't', url: 'https://kaspi.kz/shop/p/x-1/' })).status).toBe(201);
  });

  it('создание групп ограничено (30 в час), дата вручения — не дальше двух лет', async () => {
    const { app } = await setup();
    const c = new Client(app, 'A');
    await c.register('A');
    const body = (exchangeDate: string) => ({ name: 'G', budget: 1000, currency: 'KZT', drawAt: isoIn(1), exchangeDate, tz: 'Asia/Almaty', autoDraw: false });
    expect((await c.post('/groups', body('9999-12-31'))).status).toBe(400);
    let last = 0;
    for (let i = 0; i < 31; i++) last = (await c.post('/groups', body(dateIn(3)))).status;
    expect(last).toBe(429);
  });

  it('перебор кодов через вступление упирается в лимит', async () => {
    const { app } = await setup();
    const c = new Client(app, 'A');
    await c.register('A');
    const codes: number[] = [];
    for (let i = 0; i < 62; i++) codes.push((await c.post(`/invites/ZZZZ${String(i).padStart(2, '0')}/join`)).status);
    expect(codes.slice(0, 60).every((s) => s === 404)).toBe(true);
    expect(codes.at(-1)).toBe(429);
  });
});
