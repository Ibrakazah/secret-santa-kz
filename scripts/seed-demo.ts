export {};
// Демо-данные через публичный API (мок-вход): npm run seed:demo -- http://localhost:8787
// Идемпотентно: если у Алии уже есть демо-группы — ничего не делает.
const base = (process.argv[2] ?? process.env.SEED_URL ?? 'http://localhost:8787').replace(/\/$/, '');

class C {
  cookie = '';
  async req(method: string, path: string, body?: unknown) {
    const res = await fetch(base + '/api' + path, {
      method,
      headers: { 'content-type': 'application/json', ...(this.cookie ? { cookie: this.cookie } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const sc = res.headers.get('set-cookie');
    const sid = sc?.match(/sid=([^;]*)/)?.[1];
    if (sid) this.cookie = `sid=${sid}`;
    const text = await res.text();
    if (!res.ok) throw new Error(`${method} ${path} → ${res.status} ${text}`);
    return text ? JSON.parse(text) : null;
  }
}

const iso = (days: number) => new Date(Date.now() + days * 86400_000).toISOString();
const date = (days: number) => iso(days).slice(0, 10);

const WISHES: Record<string, { items: { title: string; comment?: string; url?: string }[]; dontGift: string; sizes: string }> = {
  'Алия': { items: [{ title: 'Книга «Тайная история»', comment: 'бумажная' }, { title: 'Набор для каллиграфии' }], dontGift: 'косметика, сладкое', sizes: 'S' },
  'Бекзат': { items: [{ title: 'Термокружка', comment: 'чёрная, 450 мл' }, { title: 'Настольная игра «Каркассон»' }], dontGift: 'носки', sizes: 'L' },
  'Дана': { items: [{ title: 'Плёночный фотоаппарат', comment: 'можно б/у' }, { title: 'Свеча с запахом хвои' }], dontGift: 'игрушки', sizes: 'M, обувь 38' },
  'Ерлан': { items: [{ title: 'Перчатки для бега' }, { title: 'Беспроводная зарядка' }], dontGift: 'алкоголь', sizes: 'XL' },
  'Жанар': { items: [{ title: 'Пазл на 1000 деталей', comment: 'пейзажи' }, { title: 'Чай улун' }], dontGift: 'кружки', sizes: 'M' },
  'Тимур': { items: [{ title: 'Скетчбук A5' }, { title: 'Маркеры для скетчинга' }], dontGift: 'одежда', sizes: '—' },
};

const anon = new C();
const users: { id: string; name: string }[] = await anon.req('GET', '/auth/mock-users');
const byName = new Map(users.map((u) => [u.name, u]));
const clients = new Map<string, C>();
for (const u of users) {
  const c = new C();
  await c.req('POST', '/auth/mock-login', { userId: u.id });
  clients.set(u.name, c);
}
const alia = clients.get('Алия')!;
const mine: { name: string }[] = await alia.req('GET', '/groups');
if (mine.some((g) => g.name.startsWith('Демо:'))) {
  console.log('Демо-группы уже есть — пропускаю');
  process.exit(0);
}

async function group(name: string, members: string[]) {
  const d = await alia.req('POST', '/groups', { name, budget: 10000, currency: 'KZT', drawAt: iso(2), exchangeDate: date(10), tz: 'Asia/Almaty', autoDraw: false });
  for (const m of members.filter((m) => m !== 'Алия')) await clients.get(m)!.req('POST', `/invites/${d.group.inviteCode}/join`);
  for (const m of members) {
    const c = clients.get(m)!;
    for (const it of WISHES[m].items) await c.req('POST', `/groups/${d.group.id}/wishlist/items`, it);
    await c.req('PUT', `/groups/${d.group.id}/wishlist/meta`, { dontGift: WISHES[m].dontGift, sizes: WISHES[m].sizes });
  }
  return d.group as { id: string; inviteCode: string };
}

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
console.log(`Готово. Код «до жеребьёвки»: ${before.inviteCode}, «после»: ${after.inviteCode}`);
