// «Попробовать за минуту»: пробная группа одним запросом POST /groups/sandbox.
import { describe, it, expect } from 'vitest';
import { eq } from 'drizzle-orm';
import { setup, Client } from './helpers';
import { groups, users } from '../src/server/db/schema';
import { SANDBOX_BOTS, SANDBOX_REUSE_MS, SANDBOX_TEXT } from '../src/server/routes/sandbox';

describe('пробная группа (POST /groups/sandbox)', () => {
  it('собирает группу: вы организатор, 5 ботов с вишлистами и ценами в бюджете', async () => {
    const { app } = await setup();
    const me = new Client(app);
    const u = await me.register('Гость');
    const r = await me.post('/groups/sandbox', { tz: 'Asia/Almaty' });
    expect(r.status, r.text).toBe(201);
    const d = r.json;
    expect(d.group.status).toBe('open');
    expect(d.group.organizerId).toBe(u.id);
    expect(d.me.isOrganizer).toBe(true);
    expect(d.group.budget).toBe(10000);
    expect(d.group.exchangeDate > new Date().toISOString().slice(0, 10)).toBe(true);
    const bots = d.members.filter((m: any) => m.isBot);
    expect(bots).toHaveLength(SANDBOX_BOTS);
    expect(d.members).toHaveLength(SANDBOX_BOTS + 1);
    for (const b of bots) {
      expect(b.isOrganizer).toBe(false);
      const w = await me.get(`/groups/${d.group.id}/wishlist?asBot=${b.userId}`);
      expect(w.status, w.text).toBe(200);
      const items = Array.isArray(w.json) ? w.json : w.json.items;
      expect(items.length).toBe(2);
      for (const it of items) expect(it.price).toBeGreaterThan(0), expect(it.price).toBeLessThanOrEqual(10000);
    }
    // цикл проходит: жеребьёвка сразу же
    expect((await me.post(`/groups/${d.group.id}/draw`)).status).toBe(200);
  });

  it('гость с EN/KZ-интерфейса остаётся на своём языке, группа и вишлисты — на нём же; без lang — русский', async () => {
    const { app } = await setup();
    for (const [lang, name] of [['en', 'Trial group'], ['kk', 'Сынақ тобы'], [undefined, 'Пробная группа']] as const) {
      const all = SANDBOX_TEXT[lang ?? 'ru'].wishes.flat().map((w) => w.title);
      const me = new Client(app);
      const reg = await me.post('/auth/mock-register', { name: 'G', avatar: 'elf', ...(lang ? { lang } : {}) });
      expect(reg.status, reg.text).toBe(200);
      expect((await me.get('/me')).json.lang).toBe(lang ?? 'ru');
      // присланные клиентом тексты (старый клиент) не используются: всё берётся из языка профиля
      const r = await me.post('/groups/sandbox', { name: 'ignored', wishes: [[{ title: 'ignored' }]] });
      expect(r.status, r.text).toBe(201);
      expect(r.json.group.name).toBe(name);
      const bot = r.json.members.find((m: any) => m.isBot);
      const w = await me.get(`/groups/${r.json.group.id}/wishlist?asBot=${bot.userId}`);
      const items = Array.isArray(w.json) ? w.json : w.json.items;
      expect(items).toHaveLength(2);
      for (const it of items) expect(all).toContain(it.title), expect(it.comment).toBeTruthy();
    }
  });

  it('у трёх языков одинаковые наборы вишлистов и цен', () => {
    const shape = (l: 'ru' | 'kk' | 'en') => SANDBOX_TEXT[l].wishes.map((ws) => ws.map((w) => w.price));
    expect(shape('kk')).toEqual(shape('ru'));
    expect(shape('en')).toEqual(shape('ru'));
    expect(SANDBOX_TEXT.ru.wishes).toHaveLength(SANDBOX_BOTS);
  });

  it('двойное нажатие не собирает вторую группу (и параллельно тоже)', async () => {
    const { app, db } = await setup();
    const me = new Client(app);
    const u = await me.register('Гость');
    const [a, b] = await Promise.all([me.post('/groups/sandbox', {}), me.post('/groups/sandbox', {})]);
    expect([a.status, b.status].sort()).toEqual([200, 201]);
    expect(a.json.group.id).toBe(b.json.group.id);
    const again = await me.post('/groups/sandbox', {});
    expect(again.status).toBe(200);
    expect(again.json.group.id).toBe(a.json.group.id);
    expect(await db.select().from(groups).where(eq(groups.organizerId, u.id))).toHaveLength(1);
    expect(await db.select().from(users).where(eq(users.botGroupId, a.json.group.id))).toHaveLength(SANDBOX_BOTS);
  });

  it('через минуту — новая группа; после жеребьёвки старая не переиспользуется', async () => {
    let clock = Date.now();
    const env = await setup({ now: () => new Date(clock) });
    const me = new Client(env.app);
    await me.register('Гость');
    const first = await me.post('/groups/sandbox', {});
    expect(first.status).toBe(201);
    expect((await me.post(`/groups/${first.json.group.id}/draw`)).status).toBe(200);
    const second = await me.post('/groups/sandbox', {});
    expect(second.status).toBe(201);
    expect(second.json.group.id).not.toBe(first.json.group.id);
    clock += SANDBOX_REUSE_MS + 1000;
    const third = await me.post('/groups/sandbox', {});
    expect(third.status).toBe(201);
    expect(third.json.group.id).not.toBe(second.json.group.id);
  });

  it('демо-аккаунту и без входа — нельзя', async () => {
    const { app, db } = await setup();
    expect((await new Client(app).post('/groups/sandbox', {})).status).toBe(401);
    const demo = new Client(app);
    const u = await demo.register('Демо');
    await db.update(users).set({ isDemo: true }).where(eq(users.id, u.id));
    const r = await demo.post('/groups/sandbox', {});
    expect(r.status).toBe(403);
    expect(await db.select().from(groups).where(eq(groups.organizerId, u.id))).toHaveLength(0);
  });

  it('лишнее в теле отклоняется валидацией', async () => {
    const { app } = await setup();
    const me = new Client(app);
    await me.register('Гость');
    const r = await me.post('/groups/sandbox', { wishes: [[{ title: 'x', price: 999999 }]] });
    expect(r.status).toBe(400);
  });
});
