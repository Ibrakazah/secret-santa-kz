// Смена и сброс пароля (ADR-39): код приходит в Telegram, ответ на запрос не выдаёт, есть ли почта.
import { describe, it, expect } from 'vitest';
import { eq } from 'drizzle-orm';
import { setup, Client } from './helpers';
import { users } from '../src/server/db/schema';

const PW = 'старый-пароль-1';
async function account(env: Awaited<ReturnType<typeof setup>>, email: string, tg: number | null) {
  const c = new Client(env.app, 'u');
  const r = await c.post('/auth/register', { email, password: PW, name: 'Гульназ', avatar: 'fox' });
  expect(r.status).toBe(200);
  if (tg != null) await env.db.update(users).set({ tgChatId: tg }).where(eq(users.id, r.json.id));
  return { c, id: r.json.id as string };
}
const codeFrom = (text: string) => text.match(/(\d{6})/)![1];

describe('пароль', () => {
  it('смена: нужен текущий пароль; после смены старые сессии закрыты, новый пароль работает', async () => {
    const env = await setup();
    const { c } = await account(env, 'g@example.com', null);
    const other = new Client(env.app, 'u2');
    expect((await other.post('/auth/login', { email: 'g@example.com', password: PW })).status).toBe(200);
    expect((await c.get('/me')).json.hasPassword).toBe(true);
    expect((await c.post('/me/password', { current: 'не тот', password: 'новый-пароль-2' })).status).toBe(400);
    expect((await c.post('/me/password', { current: PW, password: 'новый-пароль-2' })).status).toBe(200);
    expect((await c.get('/me')).status).toBe(200); // своя сессия пересоздана
    expect((await other.get('/me')).status).toBe(401); // чужая закрыта
    expect((await other.post('/auth/login', { email: 'g@example.com', password: PW })).status).toBe(401);
    expect((await other.post('/auth/login', { email: 'g@example.com', password: 'новый-пароль-2' })).status).toBe(200);
  });

  it('сброс: одинаковый ответ для любой почты; код из Telegram меняет пароль и входит', async () => {
    const env = await setup();
    await account(env, 'tg@example.com', 777);
    await account(env, 'notg@example.com', null);
    const anon = new Client(env.app, 'anon');
    const answers = await Promise.all(['tg@example.com', 'notg@example.com', 'nobody@example.com'].map((email) => anon.post('/auth/reset/request', { email })));
    expect(answers.map((a) => a.status)).toEqual([204, 204, 204]);
    expect(env.sent.filter((s) => /Код для нового пароля/.test(s.text)).map((s) => s.chatId)).toEqual([777]);
    const code = codeFrom(env.sent.at(-1)!.text);
    const wrong = code === '000000' ? '111111' : '000000';
    expect((await anon.post('/auth/reset/confirm', { email: 'tg@example.com', code: wrong, password: 'новый-пароль-3' })).status).toBe(400);
    const ok = await anon.post('/auth/reset/confirm', { email: 'tg@example.com', code, password: 'новый-пароль-3' });
    expect(ok.status).toBe(200);
    expect((await anon.get('/me')).status).toBe(200);
    // код одноразовый
    expect((await anon.post('/auth/reset/confirm', { email: 'tg@example.com', code, password: 'ещё-пароль-4' })).status).toBe(400);
  });

  it('сброс: после 5 неверных попыток даже верный код не принимается; код живёт 15 минут', async () => {
    let t = Date.now();
    const env = await setup({ now: () => new Date(t) });
    await account(env, 'tg@example.com', 1);
    const anon = new Client(env.app, 'anon');
    await anon.post('/auth/reset/request', { email: 'tg@example.com' });
    const code = codeFrom(env.sent.at(-1)!.text);
    const wrong = code === '000000' ? '111111' : '000000';
    for (let i = 0; i < 5; i++) await anon.post('/auth/reset/confirm', { email: 'tg@example.com', code: wrong, password: 'новый-пароль-3' });
    expect((await anon.post('/auth/reset/confirm', { email: 'tg@example.com', code, password: 'новый-пароль-3' })).status).toBe(400);

    t += 3600_000; // новый час — лимит запросов обновился
    await anon.post('/auth/reset/request', { email: 'tg@example.com' });
    const code2 = codeFrom(env.sent.at(-1)!.text);
    t += 16 * 60_000;
    expect((await anon.post('/auth/reset/confirm', { email: 'tg@example.com', code: code2, password: 'новый-пароль-3' })).status).toBe(400);
  });

  it('сброс: 12 параллельных неверных кодов исчерпывают лимит, верный код после них отклонён', async () => {
    const env = await setup();
    await account(env, 'tg@example.com', 1);
    const anon = new Client(env.app, 'anon');
    await anon.post('/auth/reset/request', { email: 'tg@example.com' });
    const code = codeFrom(env.sent.at(-1)!.text);
    const wrong = code === '000000' ? '111111' : '000000';
    const rs = await Promise.all(Array.from({ length: 12 }, () => anon.post('/auth/reset/confirm', { email: 'tg@example.com', code: wrong, password: 'новый-пароль-3' })));
    expect(rs.every((r) => r.status === 400)).toBe(true);
    expect((await anon.post('/auth/reset/confirm', { email: 'tg@example.com', code, password: 'новый-пароль-3' })).status).toBe(400);
  });

  it('сброс: верный код работает после 4 неверных подряд', async () => {
    const env = await setup();
    await account(env, 'tg@example.com', 1);
    const anon = new Client(env.app, 'anon');
    await anon.post('/auth/reset/request', { email: 'tg@example.com' });
    const code = codeFrom(env.sent.at(-1)!.text);
    const wrong = code === '000000' ? '111111' : '000000';
    for (let i = 0; i < 4; i++) expect((await anon.post('/auth/reset/confirm', { email: 'tg@example.com', code: wrong, password: 'новый-пароль-3' })).status).toBe(400);
    expect((await anon.post('/auth/reset/confirm', { email: 'tg@example.com', code, password: 'новый-пароль-3' })).status).toBe(200);
  });

  it('сброс: новый запрос кода возвращает 5 попыток; верный код срабатывает ровно один раз даже параллельно', async () => {
    const env = await setup();
    await account(env, 'tg@example.com', 1);
    const anon = new Client(env.app, 'anon');
    await anon.post('/auth/reset/request', { email: 'tg@example.com' });
    const old = codeFrom(env.sent.at(-1)!.text);
    const wrong = (c: string) => (c === '000000' ? '111111' : '000000');
    for (let i = 0; i < 5; i++) await anon.post('/auth/reset/confirm', { email: 'tg@example.com', code: wrong(old), password: 'новый-пароль-3' });
    expect((await anon.post('/auth/reset/confirm', { email: 'tg@example.com', code: old, password: 'новый-пароль-3' })).status).toBe(400);
    await anon.post('/auth/reset/request', { email: 'tg@example.com' });
    const code = codeFrom(env.sent.at(-1)!.text);
    const both = await Promise.all([1, 2].map(() => anon.post('/auth/reset/confirm', { email: 'tg@example.com', code, password: 'новый-пароль-4' })));
    expect(both.map((r) => r.status).sort()).toEqual([200, 400]);
  });
});
