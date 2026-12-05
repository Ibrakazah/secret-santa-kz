import { describe, it, expect } from 'vitest';
import { sql } from 'drizzle-orm';
import { setup, Client } from './helpers';

describe('вход по почте и паролю', () => {
  it('регистрация, повтор почты, слабый пароль, неверный пароль, хеш, лимит попыток', async () => {
    const { app, db } = await setup();
    const a = new Client(app);
    const r = await a.post('/auth/register', { email: 'Aliya@Mail.kz', password: 'secret123', name: 'Алия', avatar: 'fox' });
    expect(r.status).toBe(200);
    expect((await a.get('/me')).json.name).toBe('Алия');

    expect((await new Client(app).post('/auth/register', { email: 'aliya@mail.kz', password: 'другой1234', name: 'X', avatar: 'fox' })).status).toBe(409);
    expect((await new Client(app).post('/auth/register', { email: 'b@b.kz', password: '123', name: 'X', avatar: 'fox' })).status).toBe(400);

    const b = new Client(app);
    expect((await b.post('/auth/login', { email: 'aliya@mail.kz', password: 'wrong-pass' })).status).toBe(401);
    const unknown = await b.post('/auth/login', { email: 'nobody@mail.kz', password: 'wrong-pass' });
    expect(unknown.json.error.message).toBe('Неверная почта или пароль');
    expect((await b.post('/auth/login', { email: 'ALIYA@mail.kz', password: 'secret123' })).status).toBe(200);
    expect((await b.get('/me')).json.name).toBe('Алия');

    const rows: any = await db.execute(sql`select password_hash from users where email is not null`);
    expect(rows.rows[0].password_hash.startsWith('scrypt$')).toBe(true);
    expect(rows.rows[0].password_hash).not.toContain('secret123');

    const brute = new Client(app);
    let last = 0;
    for (let i = 0; i < 11; i++) last = (await brute.post('/auth/login', { email: 'x@y.kz', password: 'nope' })).status;
    expect(last).toBe(429);
  });

  it('демо-вход не пускает под чужой не-демо аккаунт', async () => {
    const { app } = await setup();
    const victim = new Client(app);
    const me = (await victim.post('/auth/register', { email: 'v@v.kz', password: 'password1', name: 'Жертва', avatar: 'elf' })).json;
    const reg = new Client(app);
    const anon = (await reg.post('/auth/mock-register', { name: 'Аноним', avatar: 'fox' })).json;
    const attacker = new Client(app);
    expect((await attacker.post('/auth/mock-login', { userId: me.id })).status).toBe(404);
    expect((await attacker.post('/auth/mock-login', { userId: anon.id })).status).toBe(404);
    expect((await attacker.get('/me')).status).toBe(401);
  });

  it('в режиме real демо-вход выключен, вход по паролю работает', async () => {
    const { app } = await setup({ env: { AUTH_MODE: 'real' } });
    const c = new Client(app);
    expect((await c.get('/auth/config')).json).toEqual({ mock: false, password: true });
    expect((await c.get('/auth/mock-users')).status).toBe(404);
    expect((await c.post('/auth/register', { email: 'a@b.kz', password: 'password1', name: 'А', avatar: 'elf' })).status).toBe(200);
  });
});

describe('атака №12: гонки', () => {
  it('одновременные регистрации одной почты — один 200, остальные 409, не 500', async () => {
    const { app } = await setup();
    const rs = await Promise.all(
      Array.from({ length: 8 }, (_, i) => new Client(app).post('/auth/register', { email: 'race@mail.kz', password: `secret12${i}`, name: 'Гонка', avatar: 'fox' })),
    );
    const codes = rs.map((r) => r.status).sort();
    expect(codes).toEqual([200, 409, 409, 409, 409, 409, 409, 409]);
  });
});

describe('GET /me?soft=1', () => {
  it('гость получает 200 null, вошедший — профиль; без soft гость по-прежнему 401', async () => {
    const env = await setup();
    const guest = new Client(env.app);
    const r = await guest.get('/me?soft=1');
    expect(r.status).toBe(200);
    expect(r.json).toBeNull();
    expect((await guest.get('/me')).status).toBe(401);
    const u = new Client(env.app);
    await u.register('Алия');
    expect((await u.get('/me?soft=1')).json.name).toBe('Алия');
  });
});
