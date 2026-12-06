// Демо-данные. Демо-аккаунты общие для всех, кто открыл сайт, поэтому раз в сутки (cron) их группы
// удаляются и создаются заново — каждый новый гость застаёт сценарий в исходном виде.
// Наполнение идёт через публичный API (мок-вход), как у живого пользователя, а не прямыми вставками в базу.
import { and, eq, inArray, isNull, sql } from 'drizzle-orm';
import type { DB } from './db/index.js';
import { groups, messages, notifications, rateLimits, users } from './db/schema.js';
import { purgeBots } from './bots/store.js';
import { asGiver } from './pairs/store.js';
import { DEMO_FINALE_NAME, DEMO_GROUP_PREFIX } from './bots/demoGuard.js';
import { DEMO_USERS } from './routes/auth.js';

/** Как отправить запрос к API: снаружи — обычный fetch по адресу, изнутри cron — app.fetch без сети. */
export type Fetcher = (path: string, init: RequestInit) => Promise<Response>;

type DemoItem = { title: string; comment?: string; url?: string; imageUrl?: string; price?: number; currency?: string };
// Желания — настоящие товары из маркетплейса (карточки, цены и фото проверены по страницам Flip.kz), чтобы в демо были видны фото, цена и плашка магазина.
// У каждого 3–5 позиций, минимум две — со ссылкой и фото. hint — о чём человек мечтает (для реплик в чате, без имён).
const flip = (id: number, folder: number, title: string, price: number, file = '1000', v?: number, comment?: string): DemoItem => ({
  title,
  ...(comment ? { comment } : {}),
  url: `https://www.flip.kz/catalog?prod=${id}`,
  imageUrl: `https://s.f.kz/prod/${folder}/${id}_${file}.jpg${v ? `?v=${v}` : ''}`,
  price,
  currency: 'KZT',
});
const WISHES: Record<string, { items: DemoItem[]; dontGift: string; sizes: string; hint: string }> = {
  'Алия': {
    items: [
      flip(2784415, 2785, 'Если все кошки в мире исчезнут', 1892, '1000', 366021, 'бумажная книга'),
      { title: 'Набор для каллиграфии', comment: 'перья и тушь, для начинающих' },
      flip(2779201, 2780, 'Картина по номерам «Ночная фея»', 3894, '1000', 164975),
      flip(964391, 965, 'Набор для выращивания «Мелисса лимонная»', 1749, '1000', 901758, 'на подоконник'),
    ],
    dontGift: 'косметика, сладкое',
    sizes: 'S',
    hint: 'книги и творчество',
  },
  'Бекзат': {
    items: [
      flip(1252710, 1253, 'Кофе молотый «Crema e Gusto»', 4450, '550', 710376),
      { title: 'Термокружка', comment: 'чёрная, 450 мл' },
      flip(1194133, 1195, 'Три товарища — Эрих Мария Ремарк', 2303, '1000', 611598),
      { title: 'Настольная игра «Каркассон»' },
    ],
    dontGift: 'носки',
    sizes: 'L',
    hint: 'кофе и настолки',
  },
  'Дана': {
    items: [
      { title: 'Плёночный фотоаппарат', comment: 'можно б/у' },
      { title: 'Свеча с запахом хвои' },
      flip(6473800, 6474, 'Вязаные митенки Doria Dore', 1980, '1000', undefined, 'серые'),
      flip(1789916, 1790, 'Раскраска по номерам «Красные фонари»', 2510, '1000', 477848),
    ],
    dontGift: 'игрушки',
    sizes: 'M, обувь 38',
    hint: 'уют и фотографию',
  },
  'Ерлан': {
    items: [
      { title: 'Перчатки для бега' },
      { title: 'Беспроводная зарядка' },
      flip(1162664, 1163, 'И дольше века длится день — Чингиз Айтматов', 1991, '1000', 878076),
      flip(1595865, 1596, 'Кэрри — Стивен Кинг', 1946, '1000', 333989),
    ],
    dontGift: 'алкоголь',
    sizes: 'XL',
    hint: 'бег и хорошие книги',
  },
  'Жанар': {
    items: [
      flip(3352469, 3353, 'Атомные привычки', 2447, '1000', 516212, 'Джеймс Клир'),
      { title: 'Пазл на 1000 деталей', comment: 'пейзажи' },
      { title: 'Чай улун' },
      flip(1054883, 1055, 'Белые ночи — Фёдор Достоевский', 1663, '1000', 215351),
      { title: 'Плед из шерсти', comment: 'тёплый, серый или бежевый' },
    ],
    dontGift: 'кружки',
    sizes: 'M',
    hint: 'чай и пазлы',
  },
  'Тимур': {
    items: [
      { title: 'Скетчбук A5' },
      { title: 'Маркеры для скетчинга' },
      flip(623982, 624, 'Набор для выращивания «Мелисса»', 2403, '550', 128766),
      flip(770710, 771, 'Набор для выращивания «Лимон»', 1312, '1000', 108810),
    ],
    dontGift: 'одежда',
    sizes: '—',
    hint: 'скетчи и рисование',
  },
};
const NAMES = Object.keys(WISHES);

// Переписка по парам. В тексте нет имён и ссылок (их сервер скрывает), у каждой пары свой вариант.
// Даритель пишет получателю («recipient»), получатель отвечает своему Санте («santa»).
const SANTA_LINES: ((hint: string) => string)[][] = [
  [
    () => 'Привет! Я твой Тайный Санта. Уже кручу в голове идеи, но хочу попасть точно в цель.',
    (h) => `Подсмотрел в твой список: там много про ${h}. Это правда твоё?`,
    () => 'Отлично, тогда ничего не выдаю. Вручу на встрече, жди сюрприз.',
  ],
  [
    () => 'Привет, получатель! Санта на связи. Скоро выберу подарок, напиши, если что-то изменится.',
    (h) => `Заметил, что тебе по душе ${h}. Угадал?`,
    () => 'Принято. Подарок почти готов, осталось красиво упаковать.',
  ],
  [
    () => 'Добрый день! Твой Тайный Санта начал поиски подарка.',
    (h) => `В списке вижу ${h}. Есть что-то, чего точно не хочется получить?`,
    () => 'Спасибо, всё учёл. Встретимся на обмене, будет интересно.',
  ],
];
const RECIPIENT_LINES: string[][] = [
  [
    'Привет, Санта! Все пожелания у меня в списке, там есть из чего выбрать.',
    'Да, это моё главное увлечение. Любой вариант оттуда порадует.',
    'Договорились, жду встречи. Спасибо, что стараешься!',
  ],
  [
    'Ура, ты нашёлся! Загляни в вишлист, я там оставил(а) ссылки.',
    'Угадал, это именно то, чем я живу последние месяцы.',
    'Тогда до встречи. Интриги столько, что не усидеть на месте.',
  ],
  [
    'Здравствуй! Мелочи в подарке любят все, но размер и цвет лучше сверить со списком.',
    'Не люблю то, что указано в разделе «не дарить», а всё остальное с радостью.',
    'Спасибо за заботу, отличное настроение перед праздником!',
  ],
];
const THANKS = [
  'Спасибо, Санта! Угадал на все сто.',
  'Это лучший подарок в этом году, буду пользоваться каждый день.',
  'Спасибо за заботу и внимание к мелочам, получилось очень тепло.',
  'Не ожидал(а) такого точного попадания, большое спасибо!',
];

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

/** Демо-аккаунты могли быть переименованы или потеряны — перед пересевом возвращаем их (идемпотентно, как seedDemoUsers). */
async function ensureDemoUsers(db: DB) {
  for (const d of DEMO_USERS) {
    const found = await db.select({ id: users.id }).from(users).where(and(eq(users.isDemo, true), eq(users.name, d.name)));
    if (!found.length) await db.insert(users).values({ name: d.name, avatar: d.avatar, isDemo: true });
  }
  // язык, сохранённый демо-герою раньше (пока его ещё запоминали), — обратно на русский: на нём сервер пишет идеи и уведомления
  await db.update(users).set({ lang: 'ru' }).where(eq(users.isDemo, true));
}

/**
 * Создаёт три демо-группы (в каждой по 6 человек). Если у Алии они уже есть — ничего не делает. Возвращает коды приглашений или null.
 * С db (cron, тесты) переписка и уведомления получают даты прошлых дней: сообщения за два разных дня, уведомления «сегодня» и «ранее».
 * Без db (скрипт по HTTP) всё создаётся «сегодня» — прямого доступа к базе у скрипта нет.
 */
export async function seedDemo(f: Fetcher, db?: DB): Promise<{ before: string; after: string } | null> {
  const iso = (days: number) => new Date(Date.now() + days * 86400_000).toISOString();
  const date = (days: number) => iso(days).slice(0, 10);
  const list: { id: string; name: string }[] = await new Client(f).req('GET', '/auth/mock-users');
  const byName = new Map(list.map((u) => [u.name, u]));
  for (const n of NAMES) if (!byName.has(n)) throw new Error(`Нет демо-аккаунта «${n}» — сид невозможен`);
  const clients = new Map<string, Client>();
  for (const n of NAMES) {
    const c = new Client(f);
    await c.req('POST', '/auth/mock-login', { userId: byName.get(n)!.id });
    clients.set(n, c);
  }
  const alia = clients.get('Алия')!;
  const mine: { name: string }[] = await alia.req('GET', '/groups');
  if (mine.some((g) => g.name.startsWith(DEMO_GROUP_PREFIX))) return null;

  const group = async (name: string) => {
    const d = await alia.req('POST', '/groups', { name, budget: 10000, currency: 'KZT', drawAt: iso(2), exchangeDate: date(10), tz: 'Asia/Almaty', autoDraw: false });
    for (const m of NAMES.filter((m) => m !== 'Алия')) await clients.get(m)!.req('POST', `/invites/${d.group.inviteCode}/join`);
    for (const m of NAMES) {
      const c = clients.get(m)!;
      for (const it of WISHES[m].items) await c.req('POST', `/groups/${d.group.id}/wishlist/items`, it);
      await c.req('PUT', `/groups/${d.group.id}/wishlist/meta`, { dontGift: WISHES[m].dontGift, sizes: WISHES[m].sizes });
    }
    return d.group as { id: string; inviteCode: string };
  };

  /**
   * Кому дарит каждый участник. API до раскрытия имени получателя не отдаёт даже дарителю (ADR-44),
   * поэтому с db берём пары из базы (pairs/store); без db (скрипт по HTTP) — условная раскладка по кругу:
   * подсказки в репликах тогда приблизительные, но переписка и статусы создаются.
   */
  const byId = new Map(list.map((u) => [u.id, u.name]));
  const recipients = async (groupId: string) => {
    const out = new Map<string, string>();
    for (const [i, m] of NAMES.entries()) {
      const a = db ? await asGiver(db, groupId, byName.get(m)!.id) : null;
      out.set(m, (a && byId.get(a.receiverId)) || NAMES[(i + 1) % NAMES.length]);
    }
    return out;
  };

  /** Переписка в каждой паре с обеих сторон: Санта, получатель, Санта… */
  const chat = async (groupId: string, rcp: Map<string, string>, messagesPerPair: number) => {
    for (const [i, giver] of NAMES.entries()) {
      const receiver = rcp.get(giver)!;
      const santa = SANTA_LINES[i % SANTA_LINES.length];
      const reply = RECIPIENT_LINES[i % RECIPIENT_LINES.length];
      for (let k = 0; k < messagesPerPair; k++) {
        const fromGiver = k % 2 === 0;
        const idx = Math.floor(k / 2);
        const text = fromGiver ? santa[idx](WISHES[receiver].hint) : reply[idx];
        const sender = clients.get(fromGiver ? giver : receiver)!;
        await sender.req('POST', `/groups/${groupId}/chat/${fromGiver ? 'recipient' : 'santa'}`, { text });
      }
    }
  };

  const before = await group('Демо: до жеребьёвки');

  // «После жеребьёвки»: куплено 4 из 6, получено 2 из 6 (получили те, чей Санта уже купил подарок).
  const after = await group('Демо: после жеребьёвки');
  await alia.req('PUT', `/groups/${after.id}/exclusions`, { pairs: [[byName.get('Бекзат')!.id, byName.get('Дана')!.id]] });
  await alia.req('POST', `/groups/${after.id}/draw`);
  const afterPairs = await recipients(after.id);
  await chat(after.id, afterPairs, 6);
  const bought = NAMES.slice(0, 4);
  for (const m of bought) await clients.get(m)!.req('POST', `/groups/${after.id}/bought`, { value: true });
  for (const m of bought.slice(0, 2)) await clients.get(afterPairs.get(m)!)!.req('POST', `/groups/${after.id}/received`, { value: true });
  await alia.req('POST', `/groups/${after.id}/remind`);

  // Группа, где всё уже случилось: все согласны на раскрытие, раскрытие открыто, есть благодарности.
  const finale = await group(DEMO_FINALE_NAME);
  await alia.req('POST', `/groups/${finale.id}/draw`);
  const finalePairs = await recipients(finale.id);
  await chat(finale.id, finalePairs, 5);
  for (const m of NAMES) {
    const c = clients.get(m)!;
    await c.req('POST', `/groups/${finale.id}/reveal/consent`, { value: true });
    await c.req('POST', `/groups/${finale.id}/bought`, { value: true });
    await c.req('POST', `/groups/${finale.id}/received`, { value: true });
  }
  await alia.req('POST', `/groups/${finale.id}/reveal/open`, { confirmEarly: true });
  // Получатели благодарят своих Сант: у четверых из шести есть благодарность.
  const thankers = NAMES.filter((n) => n !== 'Алия').slice(0, THANKS.length);
  for (const [i, m] of thankers.entries()) await clients.get(m)!.req('POST', `/groups/${finale.id}/thanks`, { text: THANKS[i] });

  if (db) await backdate(db, [after.id, finale.id]);
  // Непрочитанными остаются три самых свежих уведомления у каждого демо-аккаунта.
  for (const m of NAMES) await keepUnread(clients.get(m)!, 3);
  return { before: before.inviteCode, after: after.inviteCode };
}

/** Сообщения — за два разных дня (разница ровно сутки), уведомления — «ранее» и «сегодня». */
async function backdate(db: DB, groupIds: string[]) {
  const ago = (hours: number) => new Date(Date.now() - hours * 3600_000).toISOString();
  // таблицу пар здесь не импортируем (инвариант кода): чат одной группы выбираем подзапросом
  const inGroups = sql`(select id from assignments where group_id in (${sql.join(groupIds.map((id) => sql`${id}::uuid`), sql`, `)}))`;
  await db
    .update(messages)
    .set({
      createdAt: sql`case when ${messages.seq} <= 3
        then ${ago(50)}::timestamptz + (${messages.seq} * interval '7 minutes')
        else ${ago(26)}::timestamptz + ((${messages.seq} - 3) * interval '9 minutes') end`,
    })
    .where(sql`${messages.assignmentId} in ${inGroups}`);
  const rows = await db.select({ id: notifications.id, kind: notifications.kind }).from(notifications).where(inArray(notifications.groupId, groupIds));
  const seen: Record<string, number> = {};
  for (const r of rows) {
    const n = (seen[r.kind] = (seen[r.kind] ?? 0) + 1);
    // жеребьёвка — позавчера, сообщения — вчера и несколько часов назад, раскрытие и напоминание — сегодня
    const hours = r.kind === 'drawn' ? 52 : r.kind === 'message' ? (n % 2 ? 26 : 4) : r.kind === 'reveal' ? 2 : 1;
    await db.update(notifications).set({ createdAt: new Date(Date.now() - hours * 3600_000 - n * 60_000) }).where(eq(notifications.id, r.id));
  }
}

/** Помечает прочитанными все уведомления, кроме `keep` самых свежих. */
async function keepUnread(c: Client, keep: number) {
  const page: { items: { id: string; read: boolean }[] } = await c.req('GET', '/notifications');
  const ids = page.items.slice(keep).filter((n) => !n.read).map((n) => n.id);
  if (ids.length) await c.req('POST', '/notifications/read', { ids });
}

/**
 * Сброс: удаляем группы, которые создали демо-аккаунты (вместе с парами, чатами и вишлистами — каскадом),
 * и уведомления демо-аккаунтов, затем создаём демо заново. Группы живых пользователей не трогаем.
 */
export async function resetDemo(db: DB, f: Fetcher) {
  await ensureDemoUsers(db);
  const demo = (await db.select({ id: users.id }).from(users).where(eq(users.isDemo, true))).map((u) => u.id);
  if (!demo.length) return 0;
  const removed = await db.delete(groups).where(inArray(groups.organizerId, demo)).returning({ id: groups.id });
  await purgeBots(db, removed.map((g) => g.id));
  await db.delete(notifications).where(inArray(notifications.userId, demo));
  // лимит сообщений (20 в минуту на человека) не должен мешать пересеву сразу после прошлого запуска
  await db.delete(rateLimits).where(inArray(rateLimits.key, demo.map((id) => `chat:${id}`)));
  await seedDemo(f, db);
  // Пересев создаёт «жеребьёвку», «сообщения», «раскрытие» — в ленте приложения они нужны, а в Telegram нет:
  // к демо-аккаунту может быть привязан чей-то настоящий Telegram, и ночью туда приходила пачка уведомлений.
  await db
    .update(notifications)
    .set({ tgSentAt: new Date() })
    .where(and(inArray(notifications.userId, demo), isNull(notifications.tgSentAt)));
  return removed.length;
}
