import { describe, it, expect, vi, afterEach } from 'vitest';
import { createHmac } from 'node:crypto';
import { eq, sql } from 'drizzle-orm';
import { setup, Client } from './helpers';
import { telegramClient } from '../src/server/notify/routes';
import { notifications, users as usersTable } from '../src/server/db/schema';
import { flushOutbox, OUTBOX_MAX_ATTEMPTS } from '../src/server/notify/events';

// Аудит бота: фальшивые Update в вебхук, исходящий Bot API подменён (реальный токен и сеть не используются).
const env = () => setup();
const SECRET = 'hook-secret';
const post = (app: any, body: unknown, headers: Record<string, string> = { 'x-telegram-bot-api-secret-token': SECRET }, raw = false) =>
  app.request('/api/telegram/webhook', {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: raw ? (body as string) : JSON.stringify(body),
  });
const priv = (text: string, chatId = 600, extra: object = {}) => ({ update_id: 1, message: { message_id: 1, chat: { id: chatId, type: 'private' }, from: { id: chatId, ...extra }, text } });
const capture = (deps: any) => {
  const out: { chatId: number; text: string; link?: string | null; button?: string }[] = [];
  deps.telegram = { send: async (chatId: number, text: string, link?: string | null, button?: string) => void out.push({ chatId, text, link, button }) };
  return out;
};

describe('вебхук: секрет', () => {
  it('401 без заголовка, с чужим, с пустым и с секретом другой длины; 200 с верным', async () => {
    const { app, deps } = await env();
    const out = capture(deps);
    expect((await post(app, priv('/start'), {})).status).toBe(401);
    for (const bad of ['', 'x', 'hook-secreT', SECRET + 'x', SECRET.slice(1), 'z'.repeat(20)]) {
      expect((await post(app, priv('/start'), { 'x-telegram-bot-api-secret-token': bad })).status).toBe(401);
    }
    expect(out).toHaveLength(0);
    expect((await post(app, priv('/start'))).status).toBe(200);
  });
  it('секрет не настроен на сервере — всегда 401 (даже с пустым заголовком)', async () => {
    const { app } = await setup({ env: { TELEGRAM_WEBHOOK_SECRET: undefined } });
    expect((await post(app, priv('/start'), { 'x-telegram-bot-api-secret-token': '' })).status).toBe(401);
    expect((await post(app, priv('/start'), {})).status).toBe(401);
  });
});

describe('вебхук: странные обновления всегда 200 и без ответа', () => {
  it('мусорное тело, не-сообщения, группы, каналы', async () => {
    const { app, deps } = await env();
    const out = capture(deps);
    for (const raw of ['', 'not json', 'null', '[]', '5', '"x"', '{', '{"message":null}', '{"message":5}', '{"message":{"chat":null}}', '{"message":{"chat":{"id":1,"type":"private"}}}']) {
      expect((await post(app, raw, undefined, true)).status, raw).toBe(200);
    }
    const other = [
      { update_id: 2, edited_message: { chat: { id: 600, type: 'private' }, from: { id: 600 }, text: '/start' } },
      { update_id: 3, callback_query: { id: 'x', from: { id: 600 }, data: 'y' } },
      { update_id: 4, channel_post: { chat: { id: -1001, type: 'channel' }, text: '/start' } },
      { update_id: 5, my_chat_member: { chat: { id: 600, type: 'private' }, new_chat_member: { status: 'kicked' } } },
      { update_id: 6, message: { chat: { id: -100500, type: 'supergroup' }, from: { id: 600 }, text: '/start join_ABC234' } },
      { update_id: 7, message: { chat: { id: 600, type: 'private' }, from: { id: 601 }, text: '/start' } }, // chat != from
      { update_id: 8, message: { chat: { id: 600, type: 'private' }, from: { id: 600 }, photo: [{}] } }, // без text → приветствие, но не падение
    ];
    for (const u of other) expect((await post(app, u)).status).toBe(200);
    // из всего перечисленного ответ получает только сообщение без текста (обычное приветствие)
    expect(out.map((o) => o.chatId)).toEqual([600]);
  });

  it('«сломавшийся» отправитель не даёт 500: синхронный throw и reject', async () => {
    const { app, deps } = await env();
    (deps as any).telegram = { send: () => { throw new Error('boom'); } };
    expect((await post(app, priv('/start'))).status).toBe(200);
    (deps as any).telegram = { send: async () => { throw new Error('403'); } };
    expect((await post(app, priv('/start', 601))).status).toBe(200);
  });
});

describe('вебхук: /start', () => {
  it('приглашение: код группы (6) и персональный код (8) открывают /j/КОД; кривые — главная', async () => {
    const { app, deps } = await env();
    const out = capture(deps);
    await post(app, priv('/start join_ABC234'));
    expect(out.at(-1)).toMatchObject({ link: 'https://santa.test/j/ABC234', button: 'Открыть группу' });
    await post(app, priv('/start join_abcdefgh'));
    expect(out.at(-1)?.link).toBe('https://santa.test/j/ABCDEFGH');
    await post(app, priv('/start@santa_test_bot join_ABC234'));
    expect(out.at(-1)?.link).toBe('https://santa.test/j/ABC234');
    for (const bad of ['/start join_AB', '/start join_ABC2345', '/start join_<b>x', '/start link_xyz', '/start ' + 'a'.repeat(5000), 'hello', '/help', '/unknown arg']) {
      await post(app, priv(bad));
      expect(out.at(-1)?.link, bad).toBe('https://santa.test');
    }
  });

  it('язык ответа — по language_code Telegram, у привязанного — по профилю', async () => {
    const { app, deps } = await env();
    const out = capture(deps);
    await post(app, priv('/start', 610, { language_code: 'kk' }));
    expect(out.at(-1)?.button).not.toBe('Открыть Тайного Санту');
    expect(out.at(-1)?.button).toBeTruthy();
    await post(app, priv('/start', 611, { language_code: 'en-US' }));
    expect(out.at(-1)?.button).toBe('Open Secret Santa');
    // привязанный, профиль en, а Telegram-клиент ru → en
    const a = new Client(app);
    await a.register('Алия');
    await a.req('PATCH', '/me', { lang: 'en' });
    const code = (await a.post('/me/telegram')).json.code as string;
    await post(app, priv(code, 612, { language_code: 'ru' }));
    await post(app, priv('/start', 612, { language_code: 'ru' }));
    expect(out.at(-1)?.button).toBe('Open Secret Santa');
  });

  it('имя аккаунта в вопросе о привязке экранируется под parse_mode=HTML', async () => {
    const { app, deps } = await env();
    const out = capture(deps);
    const a = new Client(app);
    await a.register('Тест');
    await a.req('PATCH', '/me', { name: 'A<b>&</b>* _x_' });
    const code = (await a.post('/me/telegram')).json.code as string;
    await post(app, priv('/start ' + code, 620));
    const t = out.at(-1)!.text;
    expect(t).toContain('A&lt;b&gt;&amp;&lt;/b&gt;* _x_');
    expect(t).not.toContain('<b>');
  });
});

describe('вебхук: злоупотребления', () => {
  it('спам /start из одного чата не создаёт строк и упирается в лимит (20/мин), другой чат не задет', async () => {
    const { app, deps, db } = await env();
    const out = capture(deps);
    const cnt = async () => {
      const r: any = await db.execute(sql`select (select count(*) from users)::int u, (select count(*) from tg_link_tokens)::int t, (select count(*) from sessions)::int s`);
      return r.rows[0];
    };
    const before = await cnt();
    for (let i = 0; i < 60; i++) expect((await post(app, priv(i % 2 ? '/start' : '/start join_ABC234', 630))).status).toBe(200);
    expect(out.filter((o) => o.chatId === 630)).toHaveLength(20);
    expect(await cnt()).toEqual(before);
    await post(app, priv('/start', 631));
    expect(out.filter((o) => o.chatId === 631)).toHaveLength(1);
  });

  it('подбор кода привязки тоже режется лимитом: после 20 попыток верный код не принимается до окна', async () => {
    const { app, deps } = await env();
    capture(deps);
    const a = new Client(app);
    await a.register('Алия');
    const code = (await a.post('/me/telegram')).json.code as string;
    for (let i = 0; i < 20; i++) await post(app, priv('x'.repeat(24 + (i % 5)), 640));
    await post(app, priv(code, 640));
    expect((await a.get('/me')).json.telegramLinked).toBe(false);
  });
});

describe('вход из Mini App: язык нового аккаунта', () => {
  const T0 = new Date('2026-12-04T10:00:00Z');
  const TOKEN = '123456:TEST-token-not-real';
  const mk = (user: object) => {
    const f: Record<string, string> = { auth_date: String(Math.floor(T0.getTime() / 1000)), user: JSON.stringify(user) };
    const dcs = Object.keys(f).sort().map((k) => `${k}=${f[k]}`).join('\n');
    const hash = createHmac('sha256', createHmac('sha256', 'WebAppData').update(TOKEN).digest()).update(dcs).digest('hex');
    return new URLSearchParams({ ...f, hash }).toString();
  };
  it('language_code kk/en переносится в users.lang (уведомления придут на языке интерфейса), мусор → ru', async () => {
    const { app } = await setup({ now: () => T0, env: { TELEGRAM_BOT_TOKEN: TOKEN } });
    const lang = async (u: object) => (await new Client(app).post('/auth/telegram', { initData: mk(u) })).json.lang;
    expect(await lang({ id: 801, first_name: 'А', language_code: 'kk' })).toBe('kk');
    expect(await lang({ id: 802, first_name: 'B', language_code: 'en' })).toBe('en');
    expect(await lang({ id: 803, first_name: 'В', language_code: 'ru' })).toBe('ru');
    expect(await lang({ id: 804, first_name: 'Г', language_code: 42 })).toBe('ru');
    expect(await lang({ id: 805, first_name: 'Д' })).toBe('ru');
  });
});

describe('исходящий клиент Bot API (fetch подменён)', () => {
  afterEach(() => vi.unstubAllGlobals());
  const stub = (statuses: number[]) => {
    const calls: any[] = [];
    vi.stubGlobal('fetch', async (_url: string, init: any) => {
      const b = JSON.parse(init.body);
      calls.push(b);
      const st = statuses[Math.min(calls.length - 1, statuses.length - 1)];
      return { ok: st >= 200 && st < 300, status: st } as Response;
    });
    return calls;
  };
  it('обычная отправка: HTML + web_app-кнопка только для https', async () => {
    const calls = stub([200]);
    const c = telegramClient('T');
    await c.send(1, '<b>x</b>', 'https://santa.test/g/1/chat?side=santa', 'Открыть');
    expect(calls[0]).toMatchObject({ chat_id: 1, parse_mode: 'HTML', reply_markup: { inline_keyboard: [[{ web_app: { url: 'https://santa.test/g/1/chat?side=santa' } }]] } });
    await c.send(1, 'x', 'http://localhost:5173/g/1');
    expect(calls[1].reply_markup).toBeUndefined();
  });
  it('400 из-за разметки: повтор простым текстом без тегов; длинный текст — сразу простым и ≤ 4096', async () => {
    const calls = stub([400, 200]);
    await telegramClient('T').send(1, '<b>Ann &amp; Bob &lt;3</b>\nтекст');
    expect(calls).toHaveLength(2);
    expect(calls[1].parse_mode).toBeUndefined();
    expect(calls[1].text).toBe('Ann & Bob <3\nтекст');
    const calls2 = stub([200]);
    await telegramClient('T').send(1, '<b>' + 'я'.repeat(6000) + '</b>');
    expect(calls2).toHaveLength(1);
    expect(calls2[0].parse_mode).toBeUndefined();
    expect(calls2[0].text.length).toBeLessThanOrEqual(4096);
  });
  it('403 (бот заблокирован) бросает ошибку со статусом — вызывающие (outbox, вебхук) её ловят', async () => {
    stub([403]);
    await expect(telegramClient('T').send(1, 'x')).rejects.toMatchObject({ status: 403 });
  });
});

describe('досылка: 403 (бот заблокирован)', () => {
  it('на 403 сразу перестаём слать это уведомление, tg_chat_id не отвязываем; обычная ошибка — повтор', async () => {
    const env = await setup();
    const u = await new Client(env.app).register('Получатель');
    await env.db.update(usersTable).set({ tgChatId: 4343 }).where(eq(usersTable.id, u.id));
    await env.settle();
    await env.db.delete(notifications);
    await env.db.insert(notifications).values([
      { userId: u.id, kind: 'reminder', title: 'blocked', body: 'b', dedupeKey: 't:403' },
    ]);
    let calls = 0;
    const blocked = async () => { calls++; throw Object.assign(new Error('telegram 403'), { status: 403 }); };
    for (let i = 0; i < 3; i++) await flushOutbox(env.db, blocked, 'https://x');
    expect(calls).toBe(1);
    const [row] = await env.db.select().from(notifications);
    expect(row.tgAttempts).toBe(OUTBOX_MAX_ATTEMPTS);
    expect(row.tgSentAt).toBeNull();
    const [usr] = await env.db.select().from(usersTable).where(eq(usersTable.id, u.id));
    expect(usr.tgChatId).toBe(4343);
    // не-403 по-прежнему повторяется
    await env.db.insert(notifications).values([{ userId: u.id, kind: 'reminder', title: 'down', body: 'b', dedupeKey: 't:500' }]);
    calls = 0;
    const down = async () => { calls++; throw Object.assign(new Error('telegram 500'), { status: 500 }); };
    for (let i = 0; i < 3; i++) await flushOutbox(env.db, down, 'https://x');
    expect(calls).toBe(3);
  });
});
