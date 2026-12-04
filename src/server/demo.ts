// Демо-данные. Демо-аккаунты общие для всех, кто открыл сайт, поэтому раз в сутки (cron) их группы
// удаляются и создаются заново — проверяющий всегда застаёт сценарий в исходном виде.
// Наполнение идёт через публичный API (мок-вход), как у живого пользователя, а не прямыми вставками в базу.
import { eq, inArray } from 'drizzle-orm';
import type { DB } from './db/index.js';
import { groups, notifications, users } from './db/schema.js';
import { purgeBots } from './bots/store.js';

/** Как отправить запрос к API: снаружи — обычный fetch по адресу, изнутри cron — app.fetch без сети. */
export type Fetcher = (path: string, init: RequestInit) => Promise<Response>;

type DemoItem = { title: string; comment?: string; url?: string; imageUrl?: string; price?: number; currency?: string };
// Часть желаний — настоящие товары из маркетплейса (данные получены нашим же парсером ссылок), чтобы в демо были видны фото, цена и плашка магазина.
const WISHES: Record<string, { items: DemoItem[]; dontGift: string; sizes: string }> = {
  'Алия': { items: [{ title: 'Если все кошки в мире исчезнут', comment: 'бумажная книга', url: 'https://www.flip.kz/catalog?prod=2784415', imageUrl: 'https://s.f.kz/prod/2785/2784415_1000.jpg?v=366021', price: 1892, currency: 'KZT' }, { title: 'Набор для каллиграфии' }], dontGift: 'косметика, сладкое', sizes: 'S' },
  'Бекзат': { items: [{ title: 'Кофе молотый «Crema e Gusto»', url: 'https://www.flip.kz/catalog?prod=1252710', imageUrl: 'https://s.f.kz/prod/1253/1252710_550.jpg?v=710376', price: 4450, currency: 'KZT' }, { title: 'Термокружка', comment: 'чёрная, 450 мл' }, { title: 'Настольная игра «Каркассон»' }], dontGift: 'носки', sizes: 'L' },
  'Дана': { items: [{ title: 'Плёночный фотоаппарат', comment: 'можно б/у' }, { title: 'Свеча с запахом хвои' }], dontGift: 'игрушки', sizes: 'M, обувь 38' },
  'Ерлан': { items: [{ title: 'Перчатки для бега' }, { title: 'Беспроводная зарядка' }], dontGift: 'алкоголь', sizes: 'XL' },
  'Жанар': { items: [{ title: 'Атомные привычки', comment: 'Джеймс Клир', url: 'https://www.flip.kz/catalog?prod=3352469', imageUrl: 'https://s.f.kz/prod/3353/3352469_1000.jpg?v=516212', price: 2447, currency: 'KZT' }, { title: 'Пазл на 1000 деталей', comment: 'пейзажи' }, { title: 'Чай улун' }], dontGift: 'кружки', sizes: 'M' },
  'Тимур': { items: [{ title: 'Скетчбук A5' }, { title: 'Маркеры для скетчинга' }], dontGift: 'одежда', sizes: '—' },
};

class Client {
  cookie = '';
  constructor(private f: Fetcher) {}
  async req(method: string, path: string, body?: unknown) {
    const res = await this.f('/api' + path, {
      method,
      headers: { 'content-type': 'application/json', ...(this.cookie ? { cookie: this.cookie } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const sid = res.headers.get('set-cookie')?.match(/sid=([^;]*)/)?.[1];
    if (sid) this.cookie = `sid=${sid}`;
    const text = await res.text();
    if (!res.ok) throw new Error(`${method} ${path} → ${res.status} ${text}`);
    return text ? JSON.parse(text) : null;
  }
}

/** Создаёт три демо-группы. Если у Алии они уже есть — ничего не делает. Возвращает коды приглашений или null. */
export async function seedDemo(f: Fetcher): Promise<{ before: string; after: string } | null> {
  const iso = (days: number) => new Date(Date.now() + days * 86400_000).toISOString();
  const date = (days: number) => iso(days).slice(0, 10);
  const users: { id: string; name: string }[] = await new Client(f).req('GET', '/auth/mock-users');
  const byName = new Map(users.map((u) => [u.name, u]));
  const clients = new Map<string, Client>();
  for (const u of users) {
    const c = new Client(f);
    await c.req('POST', '/auth/mock-login', { userId: u.id });
    clients.set(u.name, c);
  }
  const alia = clients.get('Алия')!;
  const mine: { name: string }[] = await alia.req('GET', '/groups');
  if (mine.some((g) => g.name.startsWith('Демо:'))) return null;

  const group = async (name: string, members: string[]) => {
    const d = await alia.req('POST', '/groups', { name, budget: 10000, currency: 'KZT', drawAt: iso(2), exchangeDate: date(10), tz: 'Asia/Almaty', autoDraw: false });
    for (const m of members.filter((m) => m !== 'Алия')) await clients.get(m)!.req('POST', `/invites/${d.group.inviteCode}/join`);
    for (const m of members) {
      const c = clients.get(m)!;
      for (const it of WISHES[m].items) await c.req('POST', `/groups/${d.group.id}/wishlist/items`, it);
      await c.req('PUT', `/groups/${d.group.id}/wishlist/meta`, { dontGift: WISHES[m].dontGift, sizes: WISHES[m].sizes });
    }
    return d.group as { id: string; inviteCode: string };
  };

  const before = await group('Демо: до жеребьёвки', ['Алия', 'Бекзат', 'Дана', 'Ерлан', 'Жанар']);
  const after = await group('Демо: после жеребьёвки', ['Алия', 'Бекзат', 'Дана', 'Ерлан', 'Жанар', 'Тимур']);
  await alia.req('PUT', `/groups/${after.id}/exclusions`, { pairs: [[byName.get('Бекзат')!.id, byName.get('Дана')!.id]] });
  await alia.req('POST', `/groups/${after.id}/draw`);
  await clients.get('Бекзат')!.req('POST', `/groups/${after.id}/chat/recipient`, { text: 'Привет! Я твой Тайный Санта 🎅 Какой цвет тебе нравится?' });
  await clients.get('Дана')!.req('POST', `/groups/${after.id}/chat/recipient`, { text: 'Привет! Есть пожелания по размеру?' });
  await clients.get('Бекзат')!.req('POST', `/groups/${after.id}/bought`, { value: true });
  // Группа, где всё уже случилось: все согласны на раскрытие, раскрытие открыто, есть благодарность.
  const finale = await group('Демо: раскрытие', ['Алия', 'Бекзат', 'Дана', 'Ерлан', 'Жанар']);
  await alia.req('POST', `/groups/${finale.id}/draw`);
  for (const m of ['Алия', 'Бекзат', 'Дана', 'Ерлан', 'Жанар']) {
    const c = clients.get(m)!;
    await c.req('POST', `/groups/${finale.id}/reveal/consent`, { value: true });
    await c.req('POST', `/groups/${finale.id}/bought`, { value: true });
    await c.req('POST', `/groups/${finale.id}/received`, { value: true });
  }
  await alia.req('POST', `/groups/${finale.id}/reveal/open`, { confirmEarly: true });
  await clients.get('Бекзат')!.req('POST', `/groups/${finale.id}/thanks`, { text: 'Спасибо, Санта! Угадал на все сто 🎄' });
  return { before: before.inviteCode, after: after.inviteCode };
}

/**
 * Сброс: удаляем группы, которые создали демо-аккаунты (вместе с парами, чатами и вишлистами — каскадом),
 * и уведомления демо-аккаунтов, затем создаём демо заново. Группы живых пользователей не трогаем.
 */
export async function resetDemo(db: DB, f: Fetcher) {
  const demo = (await db.select({ id: users.id }).from(users).where(eq(users.isDemo, true))).map((u) => u.id);
  if (!demo.length) return 0;
  const removed = await db.delete(groups).where(inArray(groups.organizerId, demo)).returning({ id: groups.id });
  await purgeBots(db, removed.map((g) => g.id));
  await db.delete(notifications).where(inArray(notifications.userId, demo));
  await seedDemo(f);
  return removed.length;
}
