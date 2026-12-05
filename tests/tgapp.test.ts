import { describe, it, expect } from 'vitest';
import { createHmac } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { setup, Client } from './helpers';
import { verifyInitData, displayName } from '../src/server/telegram/initdata';

const TOKEN = '123456:TEST-token-not-real';
const T0 = new Date('2026-12-04T10:00:00Z');
const sec = (d: Date) => Math.floor(d.getTime() / 1000);

/** Независимая от продакшн-кода сборка подписи — прямо по документации Telegram. */
function sign(fields: Record<string, string>, token = TOKEN) {
  const dcs = Object.keys(fields).sort().map((k) => `${k}=${fields[k]}`).join('\n');
  const secret = createHmac('sha256', 'WebAppData').update(token).digest();
  return createHmac('sha256', secret).update(dcs).digest('hex');
}
function initData(user: object, opts: { authDate?: number; token?: string; extra?: Record<string, string> } = {}) {
  const fields: Record<string, string> = {
    auth_date: String(opts.authDate ?? sec(T0)),
    query_id: 'AAHdF6IQAAAAAN0XohDhrOrc',
    user: JSON.stringify(user),
    ...opts.extra,
  };
  const hash = sign(fields, opts.token);
  return new URLSearchParams({ ...fields, hash }).toString();
}
const tgUser = (id = 777001, extra: object = {}) => ({ id, first_name: 'Айгерим', username: 'aigerim_secret', photo_url: 'https://t.me/i/userpic/320/x.jpg', language_code: 'ru', ...extra });

const env = () => setup({ now: () => T0, env: { TELEGRAM_BOT_TOKEN: TOKEN } });

describe('формат подписи initData', () => {
  it('фиксированный пример, посчитанный заново по алгоритму', () => {
    // data_check_string: "auth_date=1700000000\nquery_id=AAA\nuser={\"id\":42,\"first_name\":\"Ali\"}"
    const fields = { auth_date: '1700000000', query_id: 'AAA', user: '{"id":42,"first_name":"Ali"}' };
    const secret = createHmac('sha256', 'WebAppData').update('111:abc').digest();
    const hash = createHmac('sha256', secret).update('auth_date=1700000000\nquery_id=AAA\nuser={"id":42,"first_name":"Ali"}').digest('hex');
    const raw = new URLSearchParams({ ...fields, hash }).toString();
    const ok = verifyInitData(raw, '111:abc', 1700000100_000);
    expect(ok).toMatchObject({ ok: true, user: { id: 42, firstName: 'Ali' }, authDate: 1700000000 });
    expect(verifyInitData(raw, '111:abd', 1700000100_000)).toMatchObject({ ok: false, reason: 'signature' });
    // порядок полей в строке запроса не важен: сортировка по ключу
    const shuffled = new URLSearchParams({ hash, user: fields.user, query_id: 'AAA', auth_date: '1700000000' }).toString();
    expect(verifyInitData(shuffled, '111:abc', 1700000100_000).ok).toBe(true);
  });
  it('окно свежести: час назад ещё можно, больше — нет; будущее дальше минуты — нет', () => {
    const at = (d: number) => verifyInitData(initData(tgUser(), { authDate: sec(T0) + d }), TOKEN, T0.getTime());
    expect(at(-3600).ok).toBe(true);
    expect(at(-3601)).toMatchObject({ ok: false, reason: 'expired' });
    expect(at(60).ok).toBe(true);
    expect(at(61)).toMatchObject({ ok: false, reason: 'expired' });
  });
  it('user.id обязателен и конечен; имя очищается', () => {
    for (const bad of [{ first_name: 'X' }, { id: '5', first_name: 'X' }, { id: 1.5, first_name: 'X' }, { id: 0, first_name: 'X' }, { id: -3, first_name: 'X' }, { id: 1e21, first_name: 'X' }]) {
      expect(verifyInitData(initData(bad), TOKEN, T0.getTime()).ok).toBe(false);
    }
    expect(displayName('  @Али\u0000 ше  ')).toBe('Али ше');
    expect(displayName('@@')).toBe('Участник');
    expect(displayName('я'.repeat(100))).toHaveLength(40);
  });
});

describe('POST /api/auth/telegram', () => {
  it('валидная подпись создаёт обычного пользователя и сессию, повторный вход — тот же', async () => {
    const { app, db } = await env();
    const c = new Client(app);
    const r = await c.post('/auth/telegram', { initData: initData(tgUser()) });
    expect(r.status).toBe(200);
    expect(r.json).toMatchObject({ name: 'Айгерим', telegramLinked: true, isDemo: false, isCurator: false });
    expect((await c.get('/me')).json.id).toBe(r.json.id);

    const c2 = new Client(app);
    const r2 = await c2.post('/auth/telegram', { initData: initData(tgUser(777001, { first_name: 'Другое' }), { extra: { query_id: 'ZZZ' } }) });
    expect(r2.json.id).toBe(r.json.id);
    expect(r2.json.name).toBe('Айгерим'); // имя после создания не перезаписывается
    const rows: any = await db.execute(sql`select is_demo, is_bot, email, password_hash, tg_chat_id, avatar from users where tg_chat_id = 777001`);
    expect(rows.rows).toHaveLength(1);
    expect(rows.rows[0]).toMatchObject({ is_demo: false, is_bot: false, email: null, password_hash: null });
    expect(Number(rows.rows[0].tg_chat_id)).toBe(777001);
    expect(['santa', 'elf', 'reindeer', 'snowman', 'penguin', 'bear', 'fox', 'owl', 'gingerbread', 'star', 'tree', 'gift']).toContain(rows.rows[0].avatar);
  });

  it('GET /me/telegram показывает linked: true, уведомления доходят без кода', async () => {
    const { app, deps, sent, db } = await env();
    const c = new Client(app);
    await c.post('/auth/telegram', { initData: initData(tgUser()) });
    expect((await c.get('/me/telegram')).json).toMatchObject({ linked: true });
    expect((await c.post('/me/telegram/test')).status).toBe(204);
    expect(sent.at(-1)?.chatId).toBe(777001);
    void deps; void db;
  });

  it('username и фото Telegram не попадают ни в ответ, ни в базу', async () => {
    const { app, db } = await env();
    const c = new Client(app);
    await c.post('/auth/telegram', { initData: initData(tgUser()) });
    await c.get('/me');
    for (const l of c.log) {
      expect(l.text).not.toContain('aigerim_secret');
      expect(l.text).not.toContain('userpic');
    }
    const all: any = await db.execute(sql`select row_to_json(u)::text as j from users u where tg_chat_id = 777001`);
    expect(all.rows[0].j).not.toContain('aigerim_secret');
    expect(all.rows[0].j).not.toContain('userpic');
  });

  it('имя: без @ и не длиннее 40', async () => {
    const { app } = await env();
    const r = await new Client(app).post('/auth/telegram', { initData: initData(tgUser(5, { first_name: '@' + 'Б'.repeat(60) })) });
    expect(r.json.name).toBe('Б'.repeat(40));
  });

  it('401: неверная подпись, чужой токен, подмена user.id после подписи, пустой hash, нет hash', async () => {
    const { app, db } = await env();
    const post = (s: string) => new Client(app).post('/auth/telegram', { initData: s });
    const good = initData(tgUser());
    expect((await post(good.replace(/hash=[0-9a-f]{4}/, 'hash=0000'))).status).toBe(401);
    expect((await post(initData(tgUser(), { token: '999:other' }))).status).toBe(401);
    const p = new URLSearchParams(good);
    p.set('user', JSON.stringify({ ...tgUser(), id: 1 }));
    expect((await post(p.toString())).status).toBe(401);
    const q = new URLSearchParams(good);
    q.set('hash', '');
    expect((await post(q.toString())).status).toBe(401);
    q.delete('hash');
    expect((await post(q.toString())).status).toBe(401);
    expect((await post('auth_date=1&user={}')).status).toBe(401);
    const n: any = await db.execute(sql`select count(*)::int as n from users where tg_chat_id is not null`);
    expect(n.rows[0].n).toBe(0);
  });

  it('401: просроченная auth_date и auth_date из будущего', async () => {
    const { app } = await env();
    const post = (s: string) => new Client(app).post('/auth/telegram', { initData: s });
    expect((await post(initData(tgUser(), { authDate: sec(T0) - 3601 }))).status).toBe(401);
    expect((await post(initData(tgUser(), { authDate: sec(T0) + 120 }))).status).toBe(401);
    expect((await post(initData(tgUser(), { authDate: sec(T0) - 100 }))).status).toBe(200);
  });

  it('400 на пустое тело; 404 без токена бота', async () => {
    const { app } = await env();
    expect((await new Client(app).post('/auth/telegram', {})).status).toBe(400);
    const no = await setup({ now: () => T0, env: { TELEGRAM_BOT_TOKEN: undefined } });
    expect((await new Client(no.app).post('/auth/telegram', { initData: initData(tgUser()) })).status).toBe(404);
  });

  it('вход допустим и для пользователя с почтой и паролем, привязанного к этому Telegram', async () => {
    const { app, db } = await env();
    const a = new Client(app);
    const me = (await a.post('/auth/register', { email: 'a@a.kz', password: 'password1', name: 'Алия', avatar: 'fox' })).json;
    await db.execute(sql`update users set tg_chat_id = 4242 where id = ${me.id}`);
    const b = new Client(app);
    const r = await b.post('/auth/telegram', { initData: initData(tgUser(4242)) });
    expect(r.status).toBe(200);
    expect(r.json.id).toBe(me.id);
    expect(r.json.name).toBe('Алия');
  });

  it('демо-аккаунт и удалённый пользователь входом не захватываются', async () => {
    const { app, db } = await env();
    const demo: any = await db.execute(sql`select id from users where is_demo limit 1`);
    await db.execute(sql`update users set tg_chat_id = 9001 where id = ${demo.rows[0].id}`);
    expect((await new Client(app).post('/auth/telegram', { initData: initData(tgUser(9001)) })).status).toBe(409);
    // мок-вход по-прежнему работает
    expect((await new Client(app).post('/auth/mock-login', { userId: demo.rows[0].id })).status).toBe(200);
    // удалённый освобождает tg_chat_id (account/index.ts) — новый вход создаёт нового пользователя
    const a = new Client(app);
    const first = (await a.post('/auth/telegram', { initData: initData(tgUser(9002)) })).json;
    expect((await a.del('/me')).status).toBe(204);
    const again = (await new Client(app).post('/auth/telegram', { initData: initData(tgUser(9002)) })).json;
    expect(again.id).not.toBe(first.id);
  });

  it('новые пользователи не боты и не демо', async () => {
    const { app, db } = await env();
    await new Client(app).post('/auth/telegram', { initData: initData(tgUser(11)) });
    await new Client(app).post('/auth/telegram', { initData: initData(tgUser(12)) });
    const n: any = await db.execute(sql`select count(*)::int as n from users where tg_chat_id in (11,12) and (is_demo or is_bot)`);
    expect(n.rows[0].n).toBe(0);
    const bot = await new Client(app).post('/auth/telegram', { initData: initData(tgUser(13, { is_bot: true })) });
    expect(bot.status).toBe(401);
  });

  it('лимиты: по IP (60/10 мин) и по tg id (20/10 мин)', async () => {
    const { app } = await env();
    let last = 0;
    for (let i = 0; i < 21; i++) last = (await new Client(app).post('/auth/telegram', { initData: initData(tgUser(31337), { extra: { query_id: 'q' + i } }) })).status;
    expect(last).toBe(429);
    // другой id с другим IP не задет
    expect((await new Client(app).req('POST', '/auth/telegram', { initData: initData(tgUser(31338)) }, { 'x-real-ip': '10.0.0.9' })).status).toBe(200);

    const { app: app2 } = await env();
    let st = 0;
    for (let i = 0; i < 61; i++) st = (await new Client(app2).req('POST', '/auth/telegram', { initData: 'auth_date=1&hash=' + 'a'.repeat(64) + '&n=' + i }, { 'x-real-ip': '10.0.0.5' })).status;
    expect(st).toBe(429);
  });
});

describe('бот: /start для Mini App', () => {
  const hook = (app: any, text: string, chatId = 555) =>
    app.request('/api/telegram/webhook', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-telegram-bot-api-secret-token': 'hook-secret' },
      body: JSON.stringify({ message: { chat: { id: chatId, type: "private" }, from: { id: chatId }, text } }),
    });
  const capture = (deps: any) => {
    const out: { chatId: number; text: string; link?: string | null; button?: string }[] = [];
    deps.telegram = { send: async (chatId: number, text: string, link?: string | null, button?: string) => void out.push({ chatId, text, link, button }) };
    return out;
  };

  it('/start join_КОД — кнопка web_app на /j/КОД; /start — на главную', async () => {
    const { app, deps } = await env();
    const out = capture(deps);
    expect((await hook(app, '/start join_ABC234')).status).toBe(200);
    expect(out.at(-1)).toMatchObject({ chatId: 555, link: 'https://santa.test/j/ABC234', button: 'Открыть группу' });
    await hook(app, '/start join_abc234');
    expect(out.at(-1)?.link).toBe('https://santa.test/j/ABC234');
    await hook(app, '/start');
    expect(out.at(-1)).toMatchObject({ link: 'https://santa.test', button: 'Открыть Тайного Санту' });
    await hook(app, '/start join_../../x');
    expect(out.at(-1)?.link).toBe('https://santa.test'); // не код группы — просто главная
  });

  it('привязка по коду сохранилась: /start КОД и голый код', async () => {
    const { app, deps, db } = await env();
    const a = new Client(app);
    await a.register('Алия');
    const out = capture(deps);
    const code = (await a.post('/me/telegram')).json.code as string;
    // ссылка из нового чата — сначала вопрос «к аккаунту «Алия»?», привязка — по коду сообщением
    await hook(app, '/start ' + code, 777);
    expect(out.at(-1)?.text).toContain('«Алия»');
    await hook(app, code, 777);
    expect(out.at(-1)?.text).toContain('Готово');
    expect((await a.get('/me')).json.telegramLinked).toBe(true);
    const code2 = (await a.post('/me/telegram')).json.code as string;
    await hook(app, code2, 778);
    expect(out.at(-1)?.text).toContain('Готово');
    void db;
  });

  it('уведомление с ссылкой уходит с link (web_app-кнопка собирается клиентом)', async () => {
    const { app, deps } = await env();
    const out = capture(deps);
    await deps.telegram!.send(1, 'x', 'https://santa.test/g/1');
    expect(out[0].link).toBe('https://santa.test/g/1');
  });
});

describe('безопасность входа и привязки', () => {
  const hook = (app: any, text: string, chatId: number) =>
    app.request('/api/telegram/webhook', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-telegram-bot-api-secret-token': 'hook-secret' },
      body: JSON.stringify({ message: { chat: { id: chatId, type: "private" }, from: { id: chatId }, text } }),
    });
  const capture = (deps: any) => {
    const out: { chatId: number; text: string }[] = [];
    deps.telegram = { send: async (chatId: number, text: string) => void out.push({ chatId, text }) };
    return out;
  };

  it('чужой код не перепривязывает чат жертвы: вход жертвы остаётся в её аккаунте', async () => {
    const { app, deps } = await env();
    const out = capture(deps);
    const victim = new Client(app);
    const v1 = (await victim.post('/auth/telegram', { initData: initData(tgUser(555)) })).json;
    const attacker = new Client(app);
    await attacker.register('Attacker');
    const code = (await attacker.post('/me/telegram')).json.code as string;
    expect((await hook(app, '/start ' + code, 555)).status).toBe(200);
    expect(out.at(-1)?.text).toContain('уже подключён к другому аккаунту');
    expect((await attacker.get('/me')).json.telegramLinked).toBe(false);
    expect((await victim.get('/me')).json.telegramLinked).toBe(true);
    const again = (await new Client(app).post('/auth/telegram', { initData: initData(tgUser(555)) })).json;
    expect(again.id).toBe(v1.id);
  });

  it('автоматический Mini App-аккаунт не осиротляет привязка из почтового аккаунта', async () => {
    const { app, deps } = await env();
    capture(deps);
    const first = (await new Client(app).post('/auth/telegram', { initData: initData(tgUser(556)) })).json;
    const b = new Client(app);
    await b.register('Борис');
    const code = (await b.post('/me/telegram')).json.code as string;
    await hook(app, code, 556);
    expect((await new Client(app).post('/auth/telegram', { initData: initData(tgUser(556)) })).json.id).toBe(first.id);
  });

  it('раунд атак №30: ссылка с чужим кодом из нового чата не привязывает его — только код, присланный сообщением', async () => {
    const { app, deps } = await env();
    const out = capture(deps);
    const attacker = new Client(app);
    await attacker.register('Attacker');
    const code = (await attacker.post('/me/telegram')).json.code as string;
    await hook(app, '/start ' + code, 424242);
    expect(out.at(-1)?.text).toContain('«Attacker»');
    expect((await attacker.get('/me')).json.telegramLinked).toBe(false);
    // жертва открывает Mini App — свой новый аккаунт, а не аккаунт автора ссылки
    const victim = (await new Client(app).post('/auth/telegram', { initData: initData(tgUser(424242)) })).json;
    expect(victim.id).not.toBe((await attacker.get('/me')).json.id);
    // осознанное «да» своего аккаунта: код обычным сообщением
    const own = new Client(app);
    await own.register('Сам');
    const c2 = (await own.post('/me/telegram')).json.code as string;
    await hook(app, '/start ' + c2, 424243);
    await hook(app, c2, 424243);
    expect((await own.get('/me')).json.telegramLinked).toBe(true);
  });

  it('раунд атак №30: группа не становится адресом уведомлений, кривые обновления — 200', async () => {
    const { app, deps } = await env();
    capture(deps);
    const a = new Client(app);
    await a.register('Алия');
    const code = (await a.post('/me/telegram')).json.code as string;
    const send = (message: unknown) =>
      app.request('/api/telegram/webhook', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-telegram-bot-api-secret-token': 'hook-secret' },
        body: JSON.stringify({ message }),
      });
    expect((await send({ chat: { id: -100123456, type: 'supergroup' }, from: { id: 1 }, text: code })).status).toBe(200);
    expect((await a.get('/me')).json.telegramLinked).toBe(false);
    for (const m of [
      { chat: { id: 5, type: 'private' }, from: { id: 5 }, text: 42 },
      { chat: { id: 5, type: 'private' }, from: { id: 5 }, text: { x: 1 } },
      { chat: { id: '5', type: 'private' }, from: { id: '5' }, text: 'hi' },
      { chat: { id: 1e30, type: 'private' }, from: { id: 1e30 }, text: 'hi' },
      { chat: { id: 1.5, type: 'private' }, from: { id: 1.5 }, text: 'hi' },
    ])
      expect((await send(m)).status).toBe(200);
  });

  it('повторная привязка своего же чата проходит', async () => {
    const { app, deps } = await env();
    const out = capture(deps);
    const a = new Client(app);
    await a.register('Алия');
    await hook(app, (await a.post('/me/telegram')).json.code, 557);
    await hook(app, (await a.post('/me/telegram')).json.code, 557);
    expect(out.at(-1)?.text).toContain('Готово');
  });

  it('CSRF: text/plain, форма и чужой Origin отклоняются, обычный запрос проходит', async () => {
    const { app } = await env();
    const body = JSON.stringify({ initData: initData(tgUser(558)) });
    const send = (headers: Record<string, string>) => app.request('/api/auth/telegram', { method: 'POST', headers, body });
    const bad1 = await send({ 'content-type': 'text/plain' });
    expect(bad1.status).toBe(415);
    expect(bad1.headers.get('set-cookie')).toBeNull();
    expect((await send({ 'content-type': 'application/x-www-form-urlencoded' })).status).toBe(415);
    const bad2 = await send({ 'content-type': 'application/json', origin: 'https://evil.example' });
    expect(bad2.status).toBe(403);
    expect(bad2.headers.get('set-cookie')).toBeNull();
    expect((await send({ 'content-type': 'application/json', origin: 'null' })).status).toBe(403);
    expect((await send({ 'content-type': 'application/json', origin: 'https://santa.test' })).status).toBe(200);
  });

  it('мусорные запросы с общего IP не блокируют настоящий вход', async () => {
    const { app } = await env();
    const ip = { 'x-real-ip': '1.2.3.4' };
    for (let i = 0; i < 61; i++) await new Client(app).req('POST', '/auth/telegram', { initData: 'auth_date=1&hash=' + 'a'.repeat(64) + '&n=' + i }, ip);
    expect((await new Client(app).req('POST', '/auth/telegram', { initData: 'auth_date=1&hash=' + 'a'.repeat(64) + '&n=x' }, ip)).status).toBe(429);
    expect((await new Client(app).req('POST', '/auth/telegram', { initData: initData(tgUser(559)) }, ip)).status).toBe(200);
  });
});
