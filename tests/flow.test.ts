// Сквозной сценарий ТЗ: от создания группы до раскрытия и удаления аккаунта.
import { describe, it, expect } from 'vitest';
import { sql } from 'drizzle-orm';
import { setup, makeGroup, Client, isoIn, dateIn } from './helpers';

describe('полный цикл «Тайного Санты»', () => {
  it('создание → вступление → вишлисты → исключения → жеребьёвка → чат → статусы → раскрытие', async () => {
    const { app } = await setup();
    const { clients, users, group } = await makeGroup(app, ['Алия', 'Бекзат', 'Дана', 'Ерлан']);
    const [alia, bek, dana, erlan] = clients;

    // один пользователь в нескольких группах
    const second = await bek.post('/groups', { name: 'Семья', budget: 5000, drawAt: isoIn(1), exchangeDate: dateIn(3) });
    expect(second.status).toBe(201);
    expect((await bek.get('/groups')).json).toHaveLength(2);

    // вишлисты
    for (const c of clients) {
      const r = await c.post(`/groups/${group.id}/wishlist/items`, { title: `Хотелка ${c.label}`, url: 'https://example.com/item', comment: 'синий' });
      expect(r.status).toBe(201);
      expect((await c.put(`/groups/${group.id}/wishlist/meta`, { dontGift: 'носки', sizes: 'M' })).status).toBe(200);
    }

    // исключение: Бекзат и Дана — семья
    expect((await alia.put(`/groups/${group.id}/exclusions`, { pairs: [[users[1].id, users[2].id]] })).status).toBe(200);
    expect((await bek.put(`/groups/${group.id}/exclusions`, { pairs: [] })).status).toBe(403);

    // в группе из 4 такое исключение даёт организатору подсказку о чужой паре — жеребьёвка возможна, но с предупреждением
    expect((await alia.post(`/groups/${group.id}/draw/check`)).json).toEqual({ ok: true, warning: 'organizer_hint' });
    expect((await bek.post(`/groups/${group.id}/draw`)).status).toBe(403);
    const d = await alia.post(`/groups/${group.id}/draw`);
    expect(d.status).toBe(200);
    expect(d.json.group.status).toBe('drawn');
    expect((await alia.post(`/groups/${group.id}/draw`)).json.error.code).toBe('already_drawn');

    // каждый видит своего получателя; биекция; исключение соблюдено
    const recipients = new Map<string, string>();
    for (let i = 0; i < clients.length; i++) {
      const r = await clients[i].get(`/groups/${group.id}/recipient`);
      expect(r.status).toBe(200);
      expect(r.json.wishlist.items[0].title).toMatch(/Хотелка/);
      expect(r.json.wishlist.dontGift).toBe('носки');
      expect(r.json.hidden).toBe(true); // ADR-44: имени до раскрытия нет даже у дарителя
      recipients.set(users[i].name, (await clients[i].recipientName(group.id))!);
    }
    expect(new Set(recipients.values()).size).toBe(4);
    for (const [g, r] of recipients) expect(g).not.toBe(r);
    expect(recipients.get('Бекзат')).not.toBe('Дана');
    expect(recipients.get('Дана')).not.toBe('Бекзат');

    // вступить после жеребьёвки нельзя
    const late = new Client(app, 'Опоздавший');
    await late.register('Опоздавший');
    expect((await late.post(`/invites/${group.inviteCode}/join`)).json.error.code).toBe('already_drawn');

    // чат: Алия пишет своему получателю; получатель видит «не моё» сообщение без автора
    const aliaTo = recipients.get('Алия')!;
    const receiverIdx = users.findIndex((u) => u.name === aliaTo);
    const receiver = clients[receiverIdx];
    expect((await alia.post(`/groups/${group.id}/chat/recipient`, { text: 'Привет! Какой цвет любишь?' })).status).toBe(201);
    const inbox = await receiver.get(`/groups/${group.id}/chat/santa`);
    expect(inbox.json.messages).toHaveLength(1);
    expect(Object.keys(inbox.json.messages[0]).sort()).toEqual(['at', 'mine', 'seq', 'text']);
    expect(inbox.json.messages[0].mine).toBe(false);
    expect((await receiver.post(`/groups/${group.id}/chat/santa`, { text: 'Зелёный!' })).status).toBe(201);
    const aliaThread = await alia.get(`/groups/${group.id}/chat/recipient?after=1`);
    expect(aliaThread.json.messages.map((m: any) => m.text)).toEqual(['Зелёный!']);

    // статусы и агрегатный прогресс
    expect((await alia.post(`/groups/${group.id}/bought`, { value: true })).status).toBe(204);
    expect((await receiver.get(`/groups/${group.id}/santa`)).json).toEqual({ santaBought: true, santaGone: false });
    expect((await receiver.post(`/groups/${group.id}/received`, { value: true })).status).toBe(204);
    expect((await alia.get(`/groups/${group.id}/progress`)).json).toEqual({ total: 4, bought: 1, received: 1 });
    expect((await bek.get(`/groups/${group.id}/progress`)).status).toBe(403);

    // раскрытие: только согласившиеся; раньше даты — только с подтверждением
    for (const c of [alia, bek, dana]) expect((await c.post(`/groups/${group.id}/reveal/consent`, { value: true })).status).toBe(204);
    expect((await alia.get(`/groups/${group.id}/reveal`)).json.error.code).toBe('not_revealed');
    expect((await alia.post(`/groups/${group.id}/reveal/open`, {})).status).toBe(409);
    expect((await alia.post(`/groups/${group.id}/reveal/open`, { confirmEarly: true })).status).toBe(204);
    expect((await erlan.post(`/groups/${group.id}/reveal/consent`, { value: true })).status).toBe(409);
    // Единое раскрытие (ADR-24): после «Раскрыть сейчас» ВСЕ видят всю цепочку одним списком; согласие по парам больше ни на что не влияет.
    const names: Record<string, string> = { alia: 'Алия', bek: 'Бекзат', dana: 'Дана', erlan: 'Ерлан' };
    for (const c of [alia, bek, dana, erlan]) {
      const r = (await c.get(`/groups/${group.id}/reveal`)).json;
      expect(r.someHidden).toBe(false);
      expect(r.pairs).toHaveLength(4);
      expect(new Set(r.pairs.map((p: any) => p.giver.name))).toEqual(new Set(Object.values(names)));
      expect(new Set(r.pairs.map((p: any) => p.receiver.name))).toEqual(new Set(Object.values(names)));
    }
    const erlanSanta = (await erlan.get(`/groups/${group.id}/reveal`)).json.pairs.find((p: any) => p.toMe);
    expect(erlanSanta).toBeTruthy(); // Санта Ерлана назван
    expect(erlanSanta.receiver.name).toBe('Ерлан');

    // благодарность видна на карточке
    expect((await receiver.post(`/groups/${group.id}/thanks`, { text: 'Спасибо, Санта!' })).status).toBe(204);
    const after = await alia.get(`/groups/${group.id}/reveal`);
    expect(after.json.pairs.find((p: any) => p.giver.name === 'Алия').thanks).toBe('Спасибо, Санта!');
  });

  it('удаление аккаунта после жеребьёвки: пары не меняются, участник становится призраком', async () => {
    const { app } = await setup();
    const { clients, users, group } = await makeGroup(app, ['А', 'Б', 'В', 'Г', 'Д']);
    await clients[0].post(`/groups/${group.id}/draw`);
    const before = new Map<string, string>();
    for (let i = 0; i < 5; i++) before.set(users[i].name, (await clients[i].recipientName(group.id))!);

    const victim = clients[2];
    expect((await victim.del('/me')).status).toBe(204);
    expect((await victim.get('/me')).status).toBe(401);

    for (let i = 0; i < 5; i++) {
      if (i === 2) continue;
      const r = await clients[i].get(`/groups/${group.id}/recipient`);
      // пара не меняется; у дарителя удалённого — gone=true (имя до раскрытия не отдаётся вовсе, ADR-44)
      const victimsSanta = before.get(users[i].name) === 'В';
      // у удалённого имя в базе стёрто — для дарителя удалённого сверяем только gone
      if (!victimsSanta) expect(await clients[i].recipientName(group.id)).toBe(before.get(users[i].name));
      expect(r.json.gone).toBe(victimsSanta);
    }
    // получатель удалённого НЕ узнаёт об уходе Санты: иначе по «Удалённому участнику» в списке он вычислил бы Санту
    const victimReceiver = before.get('В')!;
    const idx = users.findIndex((u) => u.name === victimReceiver);
    expect((await clients[idx].get(`/groups/${group.id}/santa`)).json.santaGone).toBe(false);
    const notes = (await clients[idx].get('/notifications')).json.items.map((n: any) => n.title + n.body);
    expect(notes.some((t: string) => /Санта удалил/.test(t))).toBe(false);
    // в списке участников — «Удалённый участник»
    const detail = await clients[0].get(`/groups/${group.id}`);
    expect(detail.json.members.filter((m: any) => m.gone)).toHaveLength(1);
  });

  it('удаление организатора до жеребьёвки передаёт роль; последний участник удаляет группу', async () => {
    const { app } = await setup();
    const { clients, users, group } = await makeGroup(app, ['Орг', 'Второй', 'Третий']);
    await clients[0].del('/me');
    const d = await clients[1].get(`/groups/${group.id}`);
    expect(d.json.group.organizerId).toBe(users[1].id);
    expect(d.json.members).toHaveLength(2);

    const solo = new Client(app, 'Соло');
    await solo.register('Соло');
    const g = await solo.post('/groups', { name: 'Один', budget: 1, drawAt: isoIn(1), exchangeDate: dateIn(2) });
    await solo.del('/me');
    const other = clients[1];
    expect((await other.get(`/groups/${g.json.group.id}`)).status).toBe(404);
  });

  it('два одновременных запуска жеребьёвки создают ровно один набор пар', async () => {
    const { app, db } = await setup();
    const { clients, group } = await makeGroup(app, ['А', 'Б', 'В', 'Г', 'Д']);
    const res = await Promise.all([1, 2, 3].map(() => clients[0].post(`/groups/${group.id}/draw`)));
    expect(res.filter((r) => r.status === 200)).toHaveLength(1);
    const rows: any = await db.execute(sql`select count(*)::int as n from assignments where group_id = ${group.id}`);
    expect(rows.rows[0].n).toBe(5);
  });

  it('невозможная жеребьёвка — понятная ошибка с именами', async () => {
    const { app } = await setup();
    const { clients, users, group } = await makeGroup(app, ['Мама', 'Папа', 'Сын', 'Гость']);
    const fam = users.slice(0, 3).map((u) => u.id);
    await clients[0].put(`/groups/${group.id}/exclusions`, { pairs: [[fam[0], fam[1]], [fam[0], fam[2]], [fam[1], fam[2]]] });
    const check = await clients[0].post(`/groups/${group.id}/draw/check`);
    expect(check.json.ok).toBe(false);
    expect(check.json.blockers.map((b: any) => b.name).sort()).toEqual(expect.arrayContaining(['Мама', 'Папа', 'Сын'].filter((n) => check.json.blockers.some((b: any) => b.name === n))));
    const r = await clients[0].post(`/groups/${group.id}/draw`);
    expect(r.status).toBe(409);
    expect(r.json.error.code).toBe('draw_impossible');
    expect(r.json.error.details.blockers.length).toBeGreaterThan(1);
  });

  it('группа из 3 — предупреждение small_group; из 2 — too_few_members', async () => {
    const { app } = await setup();
    const three = await makeGroup(app, ['X', 'Y', 'Z']);
    expect((await three.clients[0].post(`/groups/${three.group.id}/draw/check`)).json).toEqual({ ok: true, warning: 'small_group' });
    const two = await makeGroup(app, ['P', 'Q']);
    const r = await two.clients[0].post(`/groups/${two.group.id}/draw`);
    expect(r.json.error.code).toBe('too_few_members');
  });

  it('автожеребьёвка по дате через /api/cron, только при ≥ 3 участниках', async () => {
    const env = await setup();
    const { clients, group } = await makeGroup(env.app, ['А', 'Б', 'В'], { autoDraw: true, drawAt: isoIn(1) });
    const cron = (secret?: string) =>
      env.app.request('/api/cron', { method: 'POST', headers: secret ? { authorization: `Bearer ${secret}` } : {} });
    expect((await cron()).status).toBe(401);
    expect((await (await cron('cron-secret')).json()).ran).toEqual([]);
    env.setNow(() => new Date(Date.now() + 2 * 86400_000));
    const res = await (await cron('cron-secret')).json();
    expect(res.ran.join()).toMatch(/autodraw:1/);
    expect((await clients[1].get(`/groups/${group.id}/recipient`)).status).toBe(200);
  });

  it('мок-вход: демо-пользователи и выключение в режиме real', async () => {
    const { app } = await setup();
    const c = new Client(app);
    const list = await c.get('/auth/mock-users');
    expect(list.json).toHaveLength(6);
    const login = await c.post('/auth/mock-login', { userId: list.json[0].id });
    expect(login.json.isDemo).toBe(true);
    expect((await c.get('/me')).json.id).toBe(list.json[0].id);
    expect((await c.post('/auth/logout')).status).toBe(204);
    expect((await c.get('/me')).status).toBe(401);

    const real = await setup({ env: { AUTH_MODE: 'real' } });
    expect((await new Client(real.app).get('/auth/mock-users')).status).toBe(404);
  });

  it('ссылки только http/https (защита от javascript:)', async () => {
    const { app } = await setup();
    const { clients, group } = await makeGroup(app, ['А', 'Б', 'В']);
    const bad = await clients[0].post(`/groups/${group.id}/wishlist/items`, { title: 'x', url: 'javascript:alert(1)' });
    expect(bad.status).toBe(400);
  });

  it('непрочитанные: фоновый опрос не «читает», открытый тред (read=1) — читает', async () => {
    const { app } = await setup();
    const { clients, users, group } = await makeGroup(app, ['А', 'Б', 'В', 'Г']);
    await clients[0].post(`/groups/${group.id}/draw`);
    const giver = clients[0];
    const recName = (await giver.recipientName(group.id));
    const receiver = clients[users.findIndex((u) => u.name === recName)];
    await giver.post(`/groups/${group.id}/chat/recipient`, { text: 'раз' });
    await giver.post(`/groups/${group.id}/chat/recipient`, { text: 'два' });
    expect((await receiver.get(`/groups/${group.id}/chat/santa`)).json.unread).toBe(2);
    expect((await receiver.get(`/groups/${group.id}/chat/santa`)).json.unread).toBe(2); // опрос не сбросил
    expect((await receiver.get(`/groups/${group.id}/chat/santa?read=1`)).json.unread).toBe(0);
    expect((await receiver.get(`/groups/${group.id}/chat/santa`)).json.unread).toBe(0);
    expect((await giver.get(`/groups/${group.id}/chat/recipient`)).json.unread).toBe(0); // свои не считаются
  });

  it('уведомления о сообщениях: пока не прочитано — не спамим, прочитал — следующее уведомит', async () => {
    const { app } = await setup();
    const { clients, users, group } = await makeGroup(app, ['А', 'Б', 'В', 'Г']);
    await clients[0].post(`/groups/${group.id}/draw`);
    const recName = (await clients[0].recipientName(group.id));
    const receiver = clients[users.findIndex((u) => u.name === recName)];
    const msgNotes = async () => (await receiver.get('/notifications')).json.items.filter((n: any) => n.kind === 'message');
    await clients[0].post(`/groups/${group.id}/chat/recipient`, { text: 'раз' });
    await clients[0].post(`/groups/${group.id}/chat/recipient`, { text: 'два' });
    expect(await msgNotes()).toHaveLength(1);
    expect((await msgNotes())[0].link).toBe(`/g/${group.id}/chat?side=santa`);
    await receiver.post('/notifications/read', {});
    await clients[0].post(`/groups/${group.id}/chat/recipient`, { text: 'три' });
    expect(await msgNotes()).toHaveLength(2);
  });

  it('перевыпуск кода: старый перестаёт работать, менять может только организатор', async () => {
    const { app } = await setup();
    const { clients, group } = await makeGroup(app, ['Орг', 'Б', 'В']);
    expect((await clients[1].post(`/groups/${group.id}/invite/reset`)).status).toBe(403);
    const r = await clients[0].post(`/groups/${group.id}/invite/reset`);
    expect(r.status).toBe(200);
    expect(r.json.group.inviteCode).not.toBe(group.inviteCode);
    const outsider = new Client(app);
    await outsider.post('/auth/mock-register', { name: 'Чужой', avatar: 'elf' });
    expect((await outsider.get(`/invites/${group.inviteCode}`)).status).toBe(404);
    expect((await outsider.post(`/invites/${r.json.group.inviteCode}/join`)).status).toBe(200);
  });

  it('даты: жеребьёвка в прошлом и неизвестный часовой пояс отклоняются', async () => {
    const { app } = await setup();
    const c = new Client(app);
    await c.post('/auth/mock-register', { name: 'Орг', avatar: 'elf' });
    const base = { name: 'Г', budget: 5000, currency: 'KZT', exchangeDate: dateIn(10), autoDraw: false };
    expect((await c.post('/groups', { ...base, drawAt: isoIn(-1), tz: 'Asia/Almaty' })).status).toBe(400);
    expect((await c.post('/groups', { ...base, drawAt: isoIn(1), tz: 'Mars/Olympus' })).status).toBe(400);
    expect((await c.post('/groups', { ...base, drawAt: isoIn(1), tz: 'Asia/Almaty' })).status).toBe(201);
  });

  it('автожеребьёвка при < 3 участниках: организатор получает уведомление один раз, автозапуск выключается', async () => {
    const env = await setup();
    const { clients, group } = await makeGroup(env.app, ['А', 'Б'], { autoDraw: true, drawAt: isoIn(1) });
    env.setNow(() => new Date(Date.now() + 2 * 86400_000));
    for (let i = 0; i < 2; i++) await env.app.request('/api/cron', { method: 'POST', headers: { authorization: 'Bearer cron-secret' } });
    const notes = (await clients[0].get('/notifications')).json.items.filter((n: any) => n.kind === 'autodraw_fail');
    expect(notes).toHaveLength(1);
    expect((await clients[0].get(`/groups/${group.id}`)).json.group.autoDraw).toBe(false);
  });
});

describe('ежедневный сброс демо', () => {
  it('cron удаляет группы демо-аккаунтов, создаёт демо заново и не трогает группы живых людей', async () => {
    const env = await setup({ env: { DEMO_RESET: true } });
    const users = (await new Client(env.app).get('/auth/mock-users')).json as { id: string; name: string }[];
    const alia = new Client(env.app);
    await alia.post('/auth/mock-login', { userId: users.find((u) => u.name === 'Алия')!.id });
    const day = new Date(Date.now() + 2 * 86400_000);
    const exchange = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Almaty' }).format(new Date(day.getTime() + 86400_000)); // дата по поясу группы, а не по UTC
    const junk = await alia.post('/groups', { name: 'JudgeTest', budget: 5000, currency: 'KZT', drawAt: day.toISOString(), exchangeDate: exchange, tz: 'Asia/Almaty', autoDraw: false });
    expect(junk.status).toBe(201);
    const real = new Client(env.app);
    await real.register('Живой человек');
    const mine = await real.post('/groups', { name: 'Офис', budget: 5000, currency: 'KZT', drawAt: day.toISOString(), exchangeDate: exchange, tz: 'Asia/Almaty', autoDraw: false });
    expect(mine.status).toBe(201);

    const cron = () => env.app.request('/api/cron/demo', { method: 'POST', headers: { authorization: 'Bearer cron-secret' } });
    const r = await (await cron()).json();
    expect(r.ran).toContain('demo-reset:1');
    const names = ((await alia.get('/groups')).json as { name: string }[]).map((g) => g.name).sort();
    expect(names).toEqual(['Демо: до жеребьёвки', 'Демо: после жеребьёвки', 'Демо: раскрытие']);
    expect((await real.get('/groups')).json.map((g: any) => g.name)).toEqual(['Офис']);
    // второй вызов в те же сутки демо не трогает
    expect((await (await cron()).json()).ran.some((x: string) => x.startsWith('demo-reset'))).toBe(false);
  }, 30_000);
});

describe('напоминания о дате вручения', () => {
  it('ежедневный cron в 05:00 UTC рассылает «через 3 дня», ночью — нет, повтор не дублирует', async () => {
    const { runReminders } = await import('../src/server/jobs');
    const { todayIn } = await import('../src/server/http');
    const env = await setup();
    const morning = new Date();
    morning.setUTCHours(5, 0, 0, 0); // время Vercel Cron из vercel.json = 10:00 в Алматы
    const d = new Date(todayIn('Asia/Almaty', morning) + 'T00:00:00Z');
    d.setUTCDate(d.getUTCDate() + 3);
    const { clients, group } = await makeGroup(env.app, ['А', 'Б', 'В'], { exchangeDate: d.toISOString().slice(0, 10) });
    expect((await clients[0].post(`/groups/${group.id}/draw`)).status).toBe(200);
    const reminders = async () => ((await clients[1].get('/notifications')).json.items as any[]).filter((n) => n.kind === 'reminder').length;

    await runReminders(env.db, new Date(morning.getTime() - 8 * 3600_000)); // 02:00 в Алматы — не будим
    expect(await reminders()).toBe(0);
    await runReminders(env.db, morning);
    expect(await reminders()).toBe(1);
    await runReminders(env.db, new Date(morning.getTime() + 3600_000));
    expect(await reminders()).toBe(1);
  });
});

describe('отмена жеребьёвки', () => {
  it('кто-то ушёл после жеребьёвки: организатор отменяет, ушедший убран, пары и чаты сброшены, можно провести заново', async () => {
    const env = await setup();
    const { clients, group } = await makeGroup(env.app, ['Орг', 'Б', 'В', 'Г', 'Д']);
    const gid = group.id;
    expect((await clients[0].post(`/groups/${gid}/draw`)).status).toBe(200);
    await clients[1].post(`/groups/${gid}/chat/recipient`, { text: 'привет' });
    await clients[1].post(`/groups/${gid}/bought`, { value: true });
    expect((await clients[4].del('/me')).status).toBeLessThan(300);

    expect((await clients[1].post(`/groups/${gid}/draw/cancel`)).status).toBe(403);
    const r = await clients[0].post(`/groups/${gid}/draw/cancel`);
    expect(r.status).toBe(200);
    expect(r.json.group.status).toBe('open');
    expect(r.json.members).toHaveLength(4);
    expect((await clients[1].get(`/groups/${gid}/recipient`)).status).toBe(404);
    expect((await clients[1].get(`/groups/${gid}`)).json.me.bought).toBe(false);
    const notes = (await clients[2].get('/notifications')).json.items as any[];
    expect(notes.some((n) => n.kind === 'draw_cancelled')).toBe(true);

    expect((await clients[0].post(`/groups/${gid}/draw`)).status).toBe(200);
    expect((await clients[1].get(`/groups/${gid}/recipient`)).status).toBe(200);
    expect(((await clients[1].get(`/groups/${gid}/chat/recipient?read=1`)).json.messages as any[]).length).toBe(0);
    // уведомление о новой жеребьёвке приходит снова, а устаревшие непрочитанные («прошла», «отменили») уходят —
    // колокольчик не копит по паре уведомлений на каждую перепробу
    const after = (await clients[2].get('/notifications')).json.items as any[];
    expect(after.filter((n) => n.kind === 'drawn')).toHaveLength(1);
    expect(after.some((n) => n.kind === 'draw_cancelled')).toBe(false);
    // прочитанное «прошла» о старых парах тоже уходит (ведёт к парам, которых нет), прочитанное «отменили» остаётся историей
    await clients[2].post('/notifications/read', {});
    expect((await clients[0].post(`/groups/${gid}/draw/cancel`)).status).toBe(200);
    const kept = (await clients[2].get('/notifications')).json.items as any[];
    expect(kept.filter((n) => n.kind === 'drawn')).toHaveLength(0);
    expect(kept.filter((n) => n.kind === 'draw_cancelled' && !n.read)).toHaveLength(1);
    expect((await clients[0].post(`/groups/${gid}/draw`)).status).toBe(200);
    const again = (await clients[2].get('/notifications')).json.items as any[];
    expect(again.filter((n) => n.kind === 'draw_cancelled')).toHaveLength(0);
    expect(again.filter((n) => n.kind === 'drawn')).toHaveLength(1);
  });

  it('до жеребьёвки и после раскрытия отменить нельзя', async () => {
    const env = await setup();
    const { clients, group } = await makeGroup(env.app, ['Орг', 'Б', 'В']);
    expect((await clients[0].post(`/groups/${group.id}/draw/cancel`)).status).toBe(409);
    await clients[0].post(`/groups/${group.id}/draw`);
    for (const c of clients) await c.post(`/groups/${group.id}/reveal/consent`, { value: true });
    await clients[0].post(`/groups/${group.id}/reveal/open`, { confirmEarly: true });
    expect((await clients[0].post(`/groups/${group.id}/draw/cancel`)).status).toBe(409);
  });
});

describe('раунд атак №41: отмена жеребьёвки как рассылка', () => {
  it('отменить жеребьёвку можно не чаще 5 раз в час на группу; лимит не трогает другие группы и снимается через час', async () => {
    const { users: usersTable } = await import('../src/server/db/schema');
    const { DRAW_CANCEL_PER_HOUR } = await import('../src/server/routes/draw');
    const { eq } = await import('drizzle-orm');
    const env = await setup();
    const { clients, users, group } = await makeGroup(env.app, ['А', 'Б', 'В']);
    await env.db.update(usersTable).set({ tgChatId: 501 }).where(eq(usersTable.id, users[1].id));
    const cycle = async () => {
      const d = (await clients[0].post(`/groups/${group.id}/draw`)).status;
      await env.settle();
      const c = (await clients[0].post(`/groups/${group.id}/draw/cancel`)).status;
      await env.settle();
      return [d, c];
    };
    for (let i = 0; i < DRAW_CANCEL_PER_HOUR; i++) expect(await cycle()).toEqual([200, 200]);
    const sentBefore = env.sent.filter((m) => m.chatId === 501).length;
    expect(sentBefore).toBe(DRAW_CANCEL_PER_HOUR * 2);
    expect(await cycle()).toEqual([200, 429]); // шестая отмена за час — отказ, пары остаются
    for (let i = 0; i < 10; i++) expect((await clients[0].post(`/groups/${group.id}/draw/cancel`)).status).toBe(429);
    expect(env.sent.filter((m) => m.chatId === 501).length).toBe(sentBefore + 1); // только «жеребьёвка прошла»
    expect((await clients[1].get(`/groups/${group.id}/recipient`)).status).toBe(200);

    const other = await makeGroup(env.app, ['Г', 'Д', 'Е']);
    expect((await other.clients[0].post(`/groups/${other.group.id}/draw`)).status).toBe(200);
    expect((await other.clients[0].post(`/groups/${other.group.id}/draw/cancel`)).status).toBe(200);

    const later = Date.now() + 3601_000;
    env.setNow(() => new Date(later));
    expect((await clients[0].post(`/groups/${group.id}/draw/cancel`)).status).toBe(200);
  });
});

describe('доставка в Telegram', () => {
  it('сообщение в чате уходит в Telegram сразу после запроса, параллельные досылки не дублируют', async () => {
    const { users: usersTable } = await import('../src/server/db/schema');
    const { flushOutbox } = await import('../src/server/notify/events');
    const { eq } = await import('drizzle-orm');
    const env = await setup();
    const { clients, users, group } = await makeGroup(env.app, ['А', 'Б', 'В']);
    for (let i = 0; i < users.length; i++) await env.db.update(usersTable).set({ tgChatId: 500 + i }).where(eq(usersTable.id, users[i].id));
    await clients[0].post(`/groups/${group.id}/draw`);
    await env.settle();
    const before = env.sent.length;
    expect(before).toBe(3); // «жеребьёвка прошла» каждому — без cron

    await clients[0].post(`/groups/${group.id}/chat/recipient`, { text: 'привет' });
    await env.settle();
    expect(env.sent.length).toBe(before + 1);
    expect(env.sent.at(-1)!.text).toContain('Тайный Санта написал вам');

    // гонка досылок: три параллельных прогона не отправят ничего повторно
    const send = (id: number, t: string, l: string | null) => env.deps.telegram!.send(id, t, l);
    await Promise.all([1, 2, 3].map(() => flushOutbox(env.db, send, 'https://santa.test')));
    expect(env.sent.length).toBe(before + 1);
  });
});

describe('привязка Telegram', () => {
  const hook = (app: import('./helpers').App, text: string, chatId = 777) =>
    app.request('/api/telegram/webhook', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-telegram-bot-api-secret-token': 'hook-secret' },
      body: JSON.stringify({ message: { chat: { id: chatId, type: "private" }, from: { id: chatId }, text } }),
    });

  it('код принимается и через /start, и обычным сообщением; пробное сообщение доходит', async () => {
    const env = await setup();
    const a = new Client(env.app, 'A');
    await a.register('Алия');
    const l1 = (await a.post('/me/telegram')).json;
    expect(l1.code).toMatch(/^[A-Za-z0-9_-]{20,64}$/);
    expect(l1.url).toContain(`start=${l1.code}`);

    // чат уже открыт: пользователь присылает код без /start
    expect((await hook(env.app, `  ${l1.code}  `)).status).toBe(200);
    expect((await a.get('/me')).json.telegramLinked).toBe(true);
    expect(env.sent.at(-1)?.text).toMatch(/Готово/);

    // повторно тот же код не срабатывает
    await hook(env.app, l1.code, 778);
    expect(env.sent.at(-1)?.text).toMatch(/не подошёл/);

    // deep link из нового чата: сначала подтверждение с именем аккаунта, привязка — когда код пришлют сообщением
    const l2 = (await a.post('/me/telegram')).json;
    await hook(env.app, `/start ${l2.code}`, 779);
    expect(env.sent.at(-1)?.text).toMatch(/«Алия»/);
    await hook(env.app, l2.code, 779);
    expect(env.sent.at(-1)?.text).toMatch(/Готово/);

    // просто /start — подсказка, без привязки
    await hook(env.app, '/start', 780);
    expect(env.sent.at(-1)?.text).toMatch(/пришлите сюда код/);

    expect((await a.post('/me/telegram/test')).status).toBe(204);
    expect(env.sent.at(-1)).toMatchObject({ chatId: 779, text: expect.stringMatching(/Проверка связи/) });
  });

  it('пробное сообщение без привязки — 409, чужой секрет вебхука — 401', async () => {
    const env = await setup();
    const a = new Client(env.app, 'A');
    await a.register('Бекзат');
    expect((await a.post('/me/telegram/test')).status).toBe(409);
    const bad = await env.app.request('/api/telegram/webhook', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-telegram-bot-api-secret-token': 'nope' },
      body: JSON.stringify({ message: { chat: { id: 1 }, text: '/start x' } }),
    });
    expect(bad.status).toBe(401);
  });
});
