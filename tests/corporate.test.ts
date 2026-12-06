// Корпоративный режим (ADR-36): импорт списка участников, персональные ссылки, отметка «вступил», большие группы.
import { describe, it, expect } from 'vitest';
import { setup, makeGroup, Client } from './helpers';
import { parseInviteList } from '../src/server/routes/inviteList';
import { draw, cryptoRng } from '../src/server/draw/algorithm';
import { csvCell } from '../src/web/lib/csv';

describe('разбор списка участников', () => {
  it('понимает «имя; контакт», табуляцию из таблицы, CSV с запятой, одну колонку с почтой; пропускает заголовок и повторы', () => {
    const { rows, skipped } = parseInviteList(
      [
        'Имя;Почта',
        'Айгерим Сапарова; aigerim@corp.kz',
        'Бекзат\t+7 701 555 44 33',
        'Иванов, Иван',
        'Дана Ким, dana@corp.kz',
        'erlan.n@corp.kz',
        '',
        'aigerim@corp.kz; Айгерим С.',
      ].join('\n'),
    );
    expect(rows).toEqual([
      { name: 'Айгерим Сапарова', contact: 'aigerim@corp.kz' },
      { name: 'Бекзат', contact: '+7 701 555 44 33' },
      { name: 'Иванов, Иван', contact: null },
      { name: 'Дана Ким', contact: 'dana@corp.kz' },
      { name: 'erlan n', contact: 'erlan.n@corp.kz' },
    ]);
    expect(skipped).toBe(2); // заголовок и повтор Айгерим (контакт первым)
  });
});

describe('персональные приглашения', () => {
  it('импорт видит только организатор; персональная ссылка ведёт в группу и отмечает вступившего', async () => {
    const env = await setup();
    const { clients, group } = await makeGroup(env.app, ['Орг', 'Б', 'В']);
    const org = clients[0];
    expect((await clients[1].post(`/groups/${group.id}/invites/import`, { text: 'Гульнара; g@corp.kz' })).status).toBe(403);
    expect((await clients[1].get(`/groups/${group.id}/invites`)).status).toBe(403);

    const r = await org.post(`/groups/${group.id}/invites/import`, { text: 'Гульнара; g@corp.kz\nТимур; t@corp.kz\nГульнара; g@corp.kz' });
    expect(r.status).toBe(200);
    expect(r.json.items).toHaveLength(2);
    expect(r.json.skipped).toBe(1);
    expect(r.json.joined).toBe(0);
    const g = r.json.items.find((x: any) => x.name === 'Гульнара');
    expect(g.code).toMatch(/^[A-Z2-9]{8}$/);
    expect(g.code).not.toBe(group.inviteCode);

    // повторный импорт того же списка ничего не дублирует
    const again = await org.post(`/groups/${group.id}/invites/import`, { text: 'Гульнара; G@corp.kz' });
    expect(again.json.items).toHaveLength(2);

    // гость открывает персональную ссылку: видит группу и своё имя из списка, но не чужие
    const guest = new Client(env.app, 'гость');
    const prev = await guest.get(`/invites/${g.code.toLowerCase()}`);
    expect(prev.status).toBe(200);
    expect(prev.json.groupId).toBe(group.id);
    expect(prev.json.personalName).toBe('Гульнара');
    expect(JSON.stringify(prev.json)).not.toContain('t@corp.kz');
    // обычный код группы personalName не даёт
    expect((await guest.get(`/invites/${group.inviteCode}`)).json.personalName).toBeNull();

    await guest.register('Гуля');
    expect((await guest.post(`/invites/${g.code}/join`)).status).toBe(200);
    expect((await guest.get(`/groups/${group.id}`)).status).toBe(200);
    const list = (await org.get(`/groups/${group.id}/invites`)).json;
    expect(list.joined).toBe(1);
    expect(list.items.find((x: any) => x.id === g.id)).toMatchObject({ joined: true, joinedName: 'Гуля' });

    // второй человек по той же ссылке вступает (код группы и так общий), но отметка остаётся за первым
    const other = new Client(env.app, 'другой');
    await other.register('Другой');
    expect((await other.post(`/invites/${g.code}/join`)).status).toBe(200);
    expect((await org.get(`/groups/${group.id}/invites`)).json.items.find((x: any) => x.id === g.id).joinedName).toBe('Гуля');

    // удаление строки списка
    const del = await org.req('DELETE', `/groups/${group.id}/invites/${g.id}`);
    expect(del.json.items).toHaveLength(1);
    expect((await guest.get(`/invites/${g.code}`)).status).toBe(404);
  });

  it('после жеребьёвки импорт закрыт; несуществующий персональный код — 404; лимит 500 строк', async () => {
    const env = await setup();
    const { clients, group } = await makeGroup(env.app, ['Орг', 'Б', 'В']);
    const org = clients[0];
    expect((await org.get('/invites/ABCDEFGH')).status).toBe(404);
    const big = Array.from({ length: 501 }, (_, i) => `Сотрудник ${i}; s${i}@corp.kz`).join('\n');
    expect((await org.post(`/groups/${group.id}/invites/import`, { text: big })).status).toBe(400);
    await org.post(`/groups/${group.id}/draw`);
    expect((await org.post(`/groups/${group.id}/invites/import`, { text: 'Поздний; p@corp.kz' })).status).toBe(409);
  });
});

describe('большие группы', () => {
  it('жеребьёвка 200 человек с исключениями укладывается в доли секунды и даёт биекцию', () => {
    const p = Array.from({ length: 200 }, (_, i) => 'u' + i);
    const ex: [string, string][] = [];
    for (let i = 0; i + 1 < p.length; i += 2) ex.push([p[i], p[i + 1]]);
    const t = performance.now();
    const r = draw({ participants: p, exclusions: ex, rng: cryptoRng, organizer: p[0] });
    expect(performance.now() - t).toBeLessThan(2000);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(new Set(r.pairs.map((x) => x.receiver)).size).toBe(200);
    expect(r.pairs.every((x) => x.giver !== x.receiver)).toBe(true);
  });
});

describe('офис за одним NAT', () => {
  it('40 коллег регистрируются с одного IP; лимит на регистрации всё же есть', async () => {
    const { REGISTER_PER_IP_HOUR } = await import('../src/server/routes/auth');
    const env = await setup();
    for (let i = 0; i < 40; i++) await new Client(env.app).register(`Коллега ${i}`);
    expect(REGISTER_PER_IP_HOUR).toBeGreaterThanOrEqual(100);
    for (let i = 40; i < REGISTER_PER_IP_HOUR; i++) await new Client(env.app).register(`Коллега ${i}`);
    expect((await new Client(env.app).post('/auth/mock-register', { name: 'Лишний', avatar: 'elf' })).status).toBe(429);
  }, 60_000);
});

describe('корпоративный режим: раунд атак №29', () => {
  it('организатор, проверивший чужую ссылку, не отмечает человека вступившим', async () => {
    const env = await setup();
    const { clients, group } = await makeGroup(env.app, ['Орг', 'Б', 'В']);
    const r = await clients[0].post(`/groups/${group.id}/invites/import`, { text: 'Гульнара; g@corp.kz' });
    const code = r.json.items[0].code;
    expect((await clients[0].post(`/invites/${code}/join`)).status).toBe(200);
    expect((await clients[1].post(`/invites/${code}/join`)).status).toBe(200);
    const list = (await clients[0].get(`/groups/${group.id}/invites`)).json;
    expect(list.joined).toBe(0);
    expect(list.items[0]).toMatchObject({ joined: false });
  });

  it('удалённый из группы снова «ждём» в списке организатора', async () => {
    const env = await setup();
    const { clients, group } = await makeGroup(env.app, ['Орг', 'Б', 'В']);
    const code = (await clients[0].post(`/groups/${group.id}/invites/import`, { text: 'Гульнара; g@corp.kz' })).json.items[0].code;
    const guest = new Client(env.app, 'гость');
    await guest.register('Гуля');
    await guest.post(`/invites/${code}/join`);
    const me = (await guest.get('/me')).json;
    expect((await clients[0].get(`/groups/${group.id}/invites`)).json.joined).toBe(1);
    expect((await clients[0].del(`/groups/${group.id}/members/${me.id}`)).status).toBeLessThan(300);
    const list = (await clients[0].get(`/groups/${group.id}/invites`)).json;
    expect(list.joined).toBe(0);
    expect(list.items[0]).toMatchObject({ joined: false });
  });

  it('управляющие символы и переключатели направления из вставленного списка вычищаются', () => {
    const { rows } = parseInviteList('Ab\u0000c; n@c.kz\nЕвгений‮теп\tq@c.kz');
    expect(rows[0].name).toBe('Ab c');
    expect(rows[1]).toEqual({ name: 'Евгений теп', contact: 'q@c.kz' });
  });

  it('CSV-экспорт: имя-формула не становится формулой в Excel', () => {
    expect(csvCell('=HYPERLINK("http://e.x","x")')).toBe(`"'=HYPERLINK(""http://e.x"",""x"")"`);
    for (const s of ['+cmd|calc', '-2+3', '@SUM(1)']) expect(csvCell(s).startsWith(`"'`)).toBe(true);
    expect(csvCell('Гульнара')).toBe('"Гульнара"');
  });
});
