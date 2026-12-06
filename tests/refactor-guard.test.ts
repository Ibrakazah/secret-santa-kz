// Страж рефакторинга (раунд атак 48, коммит 56551d5): роуты пар и групп разрезаны на файлы, 7 проверок заменены на giverPair/receiverPair.
// Здесь — поведение, а не структура: кто что может читать и менять, одинаковые 404, порядок монтирования роутеров.
// Каждая перенесённая ручка: чужой (не участник) → 404, аноним → 401, участник вместо организатора → 403, участник не видит чужую пару.
import { describe, it, expect, beforeAll } from 'vitest';
import { setup, makeGroup, Client, seeded } from './helpers';
import { stripJpegMeta } from '../src/server/pairs/thanks';

type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
type R = { m: Method; p: string; b?: unknown; org?: boolean };

const NAMES = ['Алия', 'Бекзат', 'Дана', 'Ерлан', 'Жанар'];
/** Метки для текстов: обычные слова, чтобы скрытие имён/телефонов/ссылок их не трогало. */
const TAG = ['альфа', 'бета', 'гамма', 'дельта', 'эпсилон'];
const UUID = '00000000-0000-4000-8000-0000000000aa';
const NOT_DRAWN = 'Жеребьёвка ещё не проведена';

/** Все ручки, перенесённые коммитом 56551d5 (pairs/* и routes/{groups,invites,inviteList,members,draw}). org — только организатор. */
function movedRoutes(g: string, otherMember: string): R[] {
  const base = `/groups/${g}`;
  return [
    // pairs/routes.ts
    { m: 'GET', p: `${base}/recipient` },
    { m: 'POST', p: `${base}/bought`, b: { value: true } },
    { m: 'POST', p: `${base}/received`, b: { value: true } },
    { m: 'GET', p: `${base}/santa` },
    { m: 'GET', p: `${base}/progress`, org: true },
    { m: 'POST', p: `${base}/remind`, org: true },
    // pairs/chat.ts
    { m: 'POST', p: `${base}/chat/preview`, b: { text: 'привет' } },
    { m: 'GET', p: `${base}/chat/recipient` },
    { m: 'GET', p: `${base}/chat/santa` },
    { m: 'POST', p: `${base}/chat/recipient`, b: { text: 'привет' } },
    { m: 'POST', p: `${base}/chat/santa`, b: { text: 'привет' } },
    // pairs/revealRoutes.ts
    { m: 'GET', p: `${base}/reveal/status` },
    { m: 'POST', p: `${base}/reveal/consent`, b: { value: true } },
    { m: 'POST', p: `${base}/reveal/open`, b: { confirmEarly: true }, org: true },
    { m: 'GET', p: `${base}/reveal` },
    // pairs/thanks.ts
    { m: 'POST', p: `${base}/thanks`, b: { text: 'спасибо' } },
    { m: 'GET', p: `${base}/thanks/${UUID}/photo` },
    // pairs/giftIdeas.ts
    { m: 'POST', p: `${base}/recipient/ideas` },
    { m: 'POST', p: `${base}/recipient/ideas/translate` },
    { m: 'GET', p: `${base}/recipient/suggestions` },
    // routes/inviteList.ts
    { m: 'GET', p: `${base}/invites`, org: true },
    { m: 'POST', p: `${base}/invites/import`, b: { text: 'Новый Человек; new@corp.kz' }, org: true },
    { m: 'DELETE', p: `${base}/invites/${UUID}`, org: true },
    // routes/invites.ts
    { m: 'POST', p: `${base}/invite/reset`, org: true },
    // routes/members.ts
    { m: 'DELETE', p: `${base}/members/${otherMember}`, org: true },
    { m: 'GET', p: `${base}/exclusions`, org: true },
    { m: 'PUT', p: `${base}/exclusions`, b: { pairs: [] }, org: true },
    // routes/draw.ts
    { m: 'POST', p: `${base}/draw/check`, org: true },
    { m: 'POST', p: `${base}/draw`, org: true },
    { m: 'POST', p: `${base}/draw/cancel`, org: true },
    // routes/groups.ts (остались на месте, но делят helpers)
    { m: 'GET', p: base },
    { m: 'PATCH', p: base, b: { name: 'Взлом' }, org: true },
    { m: 'DELETE', p: base, org: true },
  ];
}

const sorted = (ms: { text: string; mine: boolean }[]) => ms.map((m) => ({ text: m.text, mine: m.mine })).sort((a, b) => a.text.localeCompare(b.text));
const call = (c: Client, r: R) => c.req(r.m, r.p, r.b === undefined && r.m !== 'GET' && r.m !== 'DELETE' ? {} : r.b);
const label = (r: R) => `${r.m} ${r.p.replace(/\/groups\/[0-9a-f-]{36}/, '/groups/:id').replace(UUID, ':uuid')}`;

// Минимальный JPEG с «геометкой» в APP1 — сервер обязан её вырезать.
function fakeJpeg(extra: number[] = []) {
  const head = [0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 1, 1, 0, 0, 1, 0, 1, 0, 0, ...extra, 0xff, 0xda, 0x00, 0x08, 1, 1, 0, 0, 0x3f, 0];
  const b = Buffer.alloc(1024, 0x42);
  b.set(head, 0);
  b.set([0xff, 0xd9], b.length - 2);
  return b;
}
const GPS = Buffer.from('Exif\0\0SECRETGPS55.75N37.61E');
const jpegWithGps = () => fakeJpeg([0xff, 0xe1, 0, GPS.length + 2, ...GPS]);

const prompts: string[] = [];
const ai = {
  complete: async ({ user }: { user: string }) => {
    prompts.push(user);
    return JSON.stringify({ ideas: [{ title: 'Идея', why: 'просто так', priceMin: 1000, priceMax: 5000, searchQuery: 'идея' }] });
  },
};

type Fx = Awaited<ReturnType<typeof makeGroup>> & { recv: number[]; giver: number[] };
let env: Awaited<ReturnType<typeof setup>>;
let outsider: Client; // залогинен, но ни в одной группе
let anon: Client; // без cookie

/** Группа из 5, жеребьёвка проведена; recv[i] — индекс получателя участника i. */
async function drawnGroup(): Promise<Fx> {
  const g = await makeGroup(env.app, NAMES);
  expect((await g.clients[0].post(`/groups/${g.group.id}/draw`)).status).toBe(200);
  const recv: number[] = [];
  for (let i = 0; i < NAMES.length; i++) {
    const r = await g.clients[i].get(`/groups/${g.group.id}/recipient`);
    expect(r.status).toBe(200);
    recv.push(NAMES.indexOf((await g.clients[i].recipientName(g.group.id))!)); // ADR-44: имя — из базы
  }
  const giver: number[] = [];
  recv.forEach((r, i) => (giver[r] = i));
  return { ...g, recv, giver };
}

let open: Awaited<ReturnType<typeof makeGroup>>; // G1: жеребьёвки нет
let drawn: Fx; // G2

beforeAll(async () => {
  env = await setup({ rng: seeded(48), ai });
  outsider = new Client(env.app, 'чужой');
  await outsider.register('Посторонний');
  anon = new Client(env.app, 'аноним');
  open = await makeGroup(env.app, NAMES);
  drawn = await drawnGroup();
}, 60_000);

// ---------------------------------------------------------------------------------------------------------------------
describe('чужой и аноним: ни одна перенесённая ручка не пускает', () => {
  const places = [
    ['группа без жеребьёвки', () => open.group.id, () => open.users[2].id],
    ['группа после жеребьёвки', () => drawn.group.id, () => drawn.users[2].id],
  ] as const;

  for (const [title, gid, other] of places) {
    it(`${title}: не участник (залогинен) получает 404 на каждой ручке и ничего не меняет`, async () => {
      const bad: string[] = [];
      for (const r of movedRoutes(gid(), other())) {
        const res = await call(outsider, r);
        if (res.status !== 404) bad.push(`${label(r)} → ${res.status} ${res.text.slice(0, 80)}`);
      }
      expect(bad).toEqual([]);
    });

    it(`${title}: участник ДРУГОЙ группы тоже получает 404`, async () => {
      const stranger = (title.includes('без') ? drawn : { clients: open.clients }).clients[1];
      const bad: string[] = [];
      for (const r of movedRoutes(gid(), other())) {
        const res = await call(stranger, r);
        if (res.status !== 404) bad.push(`${label(r)} → ${res.status} ${res.text.slice(0, 80)}`);
      }
      expect(bad).toEqual([]);
    });

    it(`${title}: аноним получает 401 на каждой ручке`, async () => {
      const bad: string[] = [];
      for (const r of movedRoutes(gid(), other())) {
        const res = await call(anon, r);
        if (res.status !== 401) bad.push(`${label(r)} → ${res.status}`);
      }
      expect(bad).toEqual([]);
    });

    it(`${title}: неверный и несуществующий id группы — 404, а не 500`, async () => {
      const bad: string[] = [];
      for (const id of ['not-a-uuid', '11111111-1111-4111-8111-111111111111']) {
        for (const r of movedRoutes(id, UUID)) {
          const res = await call(open.clients[0], r);
          if (res.status !== 404) bad.push(`${label(r)} [${id}] → ${res.status}`);
        }
      }
      expect(bad).toEqual([]);
    });
  }

  it('после всех попыток чужого обе группы целы: статус, код приглашения, состав, пары', async () => {
    const o = (await open.clients[0].get(`/groups/${open.group.id}`)).json;
    expect(o.group.status).toBe('open');
    expect(o.group.inviteCode).toBe(open.group.inviteCode);
    expect(o.members).toHaveLength(5);
    const d = (await drawn.clients[0].get(`/groups/${drawn.group.id}`)).json;
    expect(d.group.status).toBe('drawn');
    expect(d.members).toHaveLength(5);
    expect((await drawn.clients[0].get(`/groups/${drawn.group.id}/invites`)).json.items).toHaveLength(0);
    // пары не изменились
    for (let i = 0; i < 5; i++) {
      expect((await drawn.clients[i].recipientName(drawn.group.id))).toBe(NAMES[drawn.recv[i]]);
    }
  });
});

// ---------------------------------------------------------------------------------------------------------------------
describe('участник, не организатор: все организаторские ручки — 403', () => {
  const orgRoutes = (g: string, other: string) => movedRoutes(g, other).filter((r) => r.org);
  it.each([
    ['без жеребьёвки', () => open],
    ['после жеребьёвки', () => drawn],
  ])('%s', async (_t, fx) => {
    const f = fx();
    const bad: string[] = [];
    for (const member of [f.clients[1], f.clients[4]]) {
      for (const r of orgRoutes(f.group.id, f.users[2].id)) {
        const res = await call(member, r);
        if (res.status !== 403) bad.push(`${label(r)} → ${res.status} ${res.text.slice(0, 80)}`);
      }
    }
    expect(bad).toEqual([]);
    // и ничего не изменилось
    const d = (await f.clients[0].get(`/groups/${f.group.id}`)).json;
    expect(d.group.inviteCode).toBe(f.group.inviteCode);
    expect(d.group.name).toBe('Офис 2026');
    expect(d.members).toHaveLength(5);
    expect(d.group.status).toBe(f === (open as unknown) ? 'open' : 'drawn');
    expect((await f.clients[0].get(`/groups/${f.group.id}/invites`)).json.items).toHaveLength(0);
    expect((await f.clients[0].get(`/groups/${f.group.id}/exclusions`)).json.pairs).toEqual([]);
  });

  it('организатор те же ручки проходит (тест не вакуумный)', async () => {
    const g = drawn.group.id;
    expect((await drawn.clients[0].get(`/groups/${g}/progress`)).status).toBe(200);
    expect((await drawn.clients[0].get(`/groups/${g}/invites`)).status).toBe(200);
    expect((await drawn.clients[0].get(`/groups/${g}/exclusions`)).status).toBe(200);
    expect((await open.clients[0].post(`/groups/${open.group.id}/draw/check`)).status).toBe(200);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
describe('до жеребьёвки: пары нет — одинаковый 404 «Жеребьёвка ещё не проведена»', () => {
  it('giverPair/receiverPair-ручки у участника группы без пар', async () => {
    const g = open.group.id;
    const c = open.clients[1];
    const rs: R[] = [
      { m: 'GET', p: `/groups/${g}/recipient` },
      { m: 'POST', p: `/groups/${g}/bought`, b: { value: true } },
      { m: 'POST', p: `/groups/${g}/received`, b: { value: true } },
      { m: 'GET', p: `/groups/${g}/santa` },
      { m: 'GET', p: `/groups/${g}/chat/recipient` },
      { m: 'GET', p: `/groups/${g}/chat/santa` },
      { m: 'POST', p: `/groups/${g}/chat/recipient`, b: { text: 'привет' } },
      { m: 'POST', p: `/groups/${g}/chat/santa`, b: { text: 'привет' } },
      { m: 'POST', p: `/groups/${g}/recipient/ideas` },
      { m: 'POST', p: `/groups/${g}/recipient/ideas/translate` },
      { m: 'GET', p: `/groups/${g}/recipient/suggestions` },
    ];
    for (const r of rs) {
      const res = await call(c, r);
      expect([label(r), res.status, res.json?.error?.message]).toEqual([label(r), 404, NOT_DRAWN]);
    }
  });

  it('раскрытие и благодарность до жеребьёвки/раскрытия — 409 not_revealed, пар в ответе нет', async () => {
    const g = open.group.id;
    for (const c of [open.clients[0], open.clients[1]]) {
      const rv = await c.get(`/groups/${g}/reveal`);
      expect(rv.status).toBe(409);
      expect(rv.json.error.code).toBe('not_revealed');
      expect(rv.text).not.toMatch(/giver|receiver/);
      const th = await c.post(`/groups/${g}/thanks`, { text: 'спасибо' });
      expect(th.status).toBe(409);
      expect((await c.get(`/groups/${g}/thanks/${UUID}/photo`)).status).toBe(409);
      expect((await c.get(`/groups/${g}/reveal/status`)).status).toBe(200);
    }
  });
});

// ---------------------------------------------------------------------------------------------------------------------
describe('участник не видит чужую пару', () => {
  it('/recipient: у каждого свой получатель, это не он сам и не чужая пара; ответ — карточка получателя без id пары', async () => {
    const seen = new Set<number>();
    for (let i = 0; i < 5; i++) {
      const r = await drawn.clients[i].get(`/groups/${drawn.group.id}/recipient`);
      expect(drawn.recv[i]).not.toBe(i);
      seen.add(drawn.recv[i]);
      expect(Object.keys(r.json).sort()).toEqual(['avatar', 'gone', 'hidden', 'name', 'wishlist']);
      // ADR-44: до раскрытия в ответе нет ничьих имён — даже получателя
      expect(r.json).toMatchObject({ name: '', avatar: 'gift', hidden: true });
      for (let k = 0; k < 5; k++) expect(r.text).not.toContain(`"name":"${NAMES[k]}"`);
    }
    expect(seen.size).toBe(5);
  });

  it('/santa: ровно два поля, без личности Санты; santaBought видит только получатель того, кто отметил «куплено» (сторона giver/receiver)', async () => {
    const g = drawn.group.id;
    for (let i = 0; i < 5; i++) {
      const s = await drawn.clients[i].get(`/groups/${g}/santa`);
      expect(s.status).toBe(200);
      expect(Object.keys(s.json).sort()).toEqual(['santaBought', 'santaGone']);
      expect(s.json).toEqual({ santaBought: false, santaGone: false });
    }
    // Санта #2 отметил «куплено»
    expect((await drawn.clients[2].post(`/groups/${g}/bought`, { value: true })).status).toBe(204);
    for (let i = 0; i < 5; i++) {
      const s = (await drawn.clients[i].get(`/groups/${g}/santa`)).json;
      expect([i, s.santaBought]).toEqual([i, i === drawn.recv[2]]); // только его получатель
    }
    // отметка «получил»: только у отметившего, и она не путается с «куплено»
    expect((await drawn.clients[3].post(`/groups/${g}/received`, { value: true })).status).toBe(204);
    const p = (await drawn.clients[0].get(`/groups/${g}/progress`)).json;
    expect(p).toEqual({ total: 5, bought: 1, received: 1 });
    for (let i = 0; i < 5; i++) {
      const me = (await drawn.clients[i].get(`/groups/${g}`)).json.me;
      expect([i, me.bought, me.received]).toEqual([i, i === 2, i === 3]);
    }
    // откат
    await drawn.clients[2].post(`/groups/${g}/bought`, { value: false });
    await drawn.clients[3].post(`/groups/${g}/received`, { value: false });
    expect((await drawn.clients[0].get(`/groups/${g}/progress`)).json).toEqual({ total: 5, bought: 0, received: 0 });
  });

  it('/progress: только агрегаты, никаких id и имён', async () => {
    const r = await drawn.clients[0].get(`/groups/${drawn.group.id}/progress`);
    expect(Object.keys(r.json).sort()).toEqual(['bought', 'received', 'total']);
  });

  describe('чат: два треда у каждого, чужие не видны', () => {
    beforeAll(async () => {
      const g = drawn.group.id;
      for (let i = 0; i < 5; i++) {
        expect((await drawn.clients[i].post(`/groups/${g}/chat/recipient`, { text: `вниз ${TAG[i]}` })).status).toBe(201);
        expect((await drawn.clients[i].post(`/groups/${g}/chat/santa`, { text: `вверх ${TAG[i]}` })).status).toBe(201);
      }
    });

    it('тред с получателем: моё «вниз» и ответ получателя «вверх»; тред с Сантой: «вниз» Санты и моё «вверх»', async () => {
      const g = drawn.group.id;
      for (let k = 0; k < 5; k++) {
        const down = (await drawn.clients[k].get(`/groups/${g}/chat/recipient`)).json.messages;
        expect(sorted(down)).toEqual(sorted([
          { text: `вниз ${TAG[k]}`, mine: true },
          { text: `вверх ${TAG[drawn.recv[k]]}`, mine: false },
        ]));
        const up = (await drawn.clients[k].get(`/groups/${g}/chat/santa`)).json.messages;
        expect(sorted(up)).toEqual(sorted([
          { text: `вниз ${TAG[drawn.giver[k]]}`, mine: false },
          { text: `вверх ${TAG[k]}`, mine: true },
        ]));
      }
    });

    it('сообщение — ровно 4 поля, в странице нет автора и id пары', async () => {
      const g = drawn.group.id;
      const page = (await drawn.clients[1].get(`/groups/${g}/chat/santa`)).json;
      expect(Object.keys(page).sort()).toEqual(['messages', 'unread', 'unreadOther']);
      for (const m of page.messages) expect(Object.keys(m).sort()).toEqual(['at', 'mine', 'seq', 'text']);
    });

    it('счётчики непрочитанного берут правильную сторону: unread — в этом треде, unreadOther — в соседнем', async () => {
      const f = await drawnGroup();
      const g = f.group.id;
      const k = 0;
      const gv = f.giver[k]; // мой Санта
      const r = f.recv[k]; // мой получатель
      expect((await f.clients[gv].post(`/groups/${g}/chat/recipient`, { text: 'от Санты' })).status).toBe(201); // в мой тред «santa»
      expect((await f.clients[r].post(`/groups/${g}/chat/santa`, { text: 'от получателя' })).status).toBe(201); // в мой тред «recipient»
      const rec = (await f.clients[k].get(`/groups/${g}/chat/recipient`)).json;
      expect([rec.messages.length, rec.unread, rec.unreadOther]).toEqual([1, 1, 1]);
      const san = (await f.clients[k].get(`/groups/${g}/chat/santa`)).json;
      expect([san.messages.length, san.unread, san.unreadOther]).toEqual([1, 1, 1]);
      // открыл тред «recipient» (read=1): в нём 0, в соседнем всё ещё 1, а у соседнего «другой» теперь 0
      await f.clients[k].get(`/groups/${g}/chat/recipient?read=1`);
      const rec2 = (await f.clients[k].get(`/groups/${g}/chat/recipient`)).json;
      const san2 = (await f.clients[k].get(`/groups/${g}/chat/santa`)).json;
      expect([rec2.unread, rec2.unreadOther]).toEqual([0, 1]);
      expect([san2.unread, san2.unreadOther]).toEqual([1, 0]);
      // чтение моего треда не «прочитало» тред собеседника: у Санты сообщение получателя не его, у него unread 0
      expect((await f.clients[gv].get(`/groups/${g}/chat/recipient`)).json.unread).toBe(0);
    });

    it('чужой не читает и не пишет в треды (404), даже зная id группы', async () => {
      const g = drawn.group.id;
      for (const side of ['recipient', 'santa']) {
        expect((await outsider.get(`/groups/${g}/chat/${side}`)).status).toBe(404);
        expect((await outsider.post(`/groups/${g}/chat/${side}`, { text: 'эй' })).status).toBe(404);
      }
      // сообщения посторонних не попали ни в чей тред
      for (let k = 0; k < 5; k++) {
        for (const side of ['recipient', 'santa']) {
          const m = (await drawn.clients[k].get(`/groups/${g}/chat/${side}`)).json.messages;
          expect(m).toHaveLength(2);
        }
      }
    });

    it('сторона в адресе: неизвестная — 404 (не 200 и не 500), метод/путь не «съедены» соседним роутом', async () => {
      const g = drawn.group.id;
      for (const side of ['giver', 'receiver', 'RECIPIENT', '0', 'santa%20']) {
        expect((await drawn.clients[0].get(`/groups/${g}/chat/${side}`)).status).toBe(404);
        expect((await drawn.clients[0].post(`/groups/${g}/chat/${side}`, { text: 'x' })).status).toBe(404);
      }
    });
  });

  it('/chat/preview не ловится параметром :side; доступен любому участнику, в том числе без пары; имена скрывает', async () => {
    for (const fx of [open, drawn]) {
      const r = await fx.clients[1].post(`/groups/${fx.group.id}/chat/preview`, { text: 'Привет, Дана и Ерлан!' });
      expect(r.status).toBe(200);
      expect(Object.keys(r.json).sort()).toEqual(['hidden', 'masked', 'text']);
      expect(r.json.masked).toBe(true);
      expect(r.json.text).not.toContain('Дана');
      expect(r.json.text).not.toContain('Ерлан');
    }
    // GET на preview — это «сторона preview» у /chat/:side → 404
    expect((await drawn.clients[1].get(`/groups/${drawn.group.id}/chat/preview`)).status).toBe(404);
  });

  it('идеи подарка: в модель уходит вишлист именно моего получателя, без имён участников и без чужих вишлистов', async () => {
    const g = drawn.group.id;
    for (let k = 0; k < 5; k++) {
      // в названии — имя участника: до модели оно не должно дойти
      const t = await drawn.clients[k].post(`/groups/${g}/wishlist/items`, { title: `хочу ${TAG[k]} и ${NAMES[(k + 1) % 5]}` });
      expect(t.status).toBe(201);
    }
    prompts.length = 0;
    const k = 0;
    const r = await drawn.clients[k].post(`/groups/${g}/recipient/ideas`);
    expect(r.status).toBe(200);
    expect(prompts).toHaveLength(1);
    expect(prompts[0]).toContain(`хочу ${TAG[drawn.recv[k]]}`);
    for (let j = 0; j < 5; j++) if (j !== drawn.recv[k]) expect(prompts[0]).not.toContain(`хочу ${TAG[j]}`);
    for (const n of NAMES) expect(prompts[0]).not.toContain(n);
    // «перевод» для русского пользователя не нужен — но только после проверки пары
    expect((await drawn.clients[k].post(`/groups/${g}/recipient/ideas/translate`)).status).toBe(409);
    // подбор из базы идей — тоже по получателю
    const s = await drawn.clients[k].get(`/groups/${g}/recipient/suggestions`);
    expect(s.status).toBe(200);
    for (const n of NAMES) expect(s.text).not.toContain(n);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
describe('раскрытие и благодарности (revealRoutes.ts, thanks.ts)', () => {
  let a: Fx;
  let b: Fx;
  let photoUrlB = '';
  let assignmentIdB = '';

  beforeAll(async () => {
    a = await drawnGroup();
    b = await drawnGroup();
  });

  it('не организатор не может раскрыть; организатор без confirmEarly получает 409; пары не видны никому до раскрытия', async () => {
    const g = a.group.id;
    expect((await a.clients[1].post(`/groups/${g}/reveal/open`, { confirmEarly: true })).status).toBe(403);
    expect((await outsider.post(`/groups/${g}/reveal/open`, { confirmEarly: true })).status).toBe(404);
    expect((await a.clients[0].post(`/groups/${g}/reveal/open`, {})).status).toBe(409);
    for (const c of a.clients) {
      const r = await c.get(`/groups/${g}/reveal`);
      expect(r.status).toBe(409);
      expect(r.json.error.code).toBe('not_revealed');
    }
    expect((await a.clients[1].get(`/groups/${g}/reveal/status`)).json.revealed ?? false).toBeFalsy();
  });

  it('устаревшее /reveal/consent меняет только мою отметку', async () => {
    const g = a.group.id;
    expect((await a.clients[1].post(`/groups/${g}/reveal/consent`, { value: true })).status).toBe(204);
    expect((await outsider.post(`/groups/${g}/reveal/consent`, { value: true })).status).toBe(404);
    expect((await a.clients[1].get(`/groups/${g}`)).json.me.revealConsent).toBe(true);
    expect((await a.clients[2].get(`/groups/${g}`)).json.me.revealConsent).toBe(false);
  });

  it('после раскрытия: участник видит всю цепочку, чужой и аноним — нет; toMe ровно у одной пары', async () => {
    const g = a.group.id;
    expect((await a.clients[0].post(`/groups/${g}/reveal/open`, { confirmEarly: true })).status).toBe(204);
    for (let k = 0; k < 5; k++) {
      const r = await a.clients[k].get(`/groups/${g}/reveal`);
      expect(r.status).toBe(200);
      expect(r.json.pairs).toHaveLength(5);
      expect(r.json.pairs.filter((p: any) => p.toMe)).toHaveLength(1);
      const mine = r.json.pairs.find((p: any) => p.toMe);
      expect(mine.receiver.name).toBe(NAMES[k]);
      expect(mine.giver.name).toBe(NAMES[a.giver[k]]);
    }
    for (const c of [outsider, anon]) {
      const r = await c.get(`/groups/${g}/reveal`);
      expect(r.status).toBe(c === anon ? 401 : 404);
      expect(r.text).not.toContain(NAMES[0]);
    }
    expect((await outsider.get(`/groups/${g}/reveal/status`)).status).toBe(404);
    expect((await outsider.post(`/groups/${g}/thanks`, { text: 'ха' })).status).toBe(404);
    expect((await outsider.get(`/groups/${g}/thanks/${UUID}/photo`)).status).toBe(404);
    // повторное раскрытие идемпотентно
    expect((await a.clients[0].post(`/groups/${g}/reveal/open`, { confirmEarly: true })).status).toBe(204);
    // «раскрыто» нельзя откатить согласием
    expect((await a.clients[1].post(`/groups/${g}/reveal/consent`, { value: false })).status).toBe(409);
  });

  it('благодарность пишется в пару, где я получатель, и видна у Санты в раскрытии только там', async () => {
    const g = a.group.id;
    for (const k of [1, 3]) {
      expect((await a.clients[k].post(`/groups/${g}/thanks`, { text: `спасибо ${TAG[k]}` })).status).toBe(204);
    }
    const pairs = (await a.clients[0].get(`/groups/${g}/reveal`)).json.pairs as any[];
    for (const p of pairs) {
      const k = NAMES.indexOf(p.receiver.name);
      expect([p.receiver.name, p.thanks]).toEqual([p.receiver.name, k === 1 || k === 3 ? `спасибо ${TAG[k]}` : null]);
    }
  });

  it('фото: JPEG без EXIF у участников, чужой и участник другой группы — одинаковый 404, чужой assignment id — 404', async () => {
    const gb = b.group.id;
    expect((await b.clients[0].post(`/groups/${gb}/reveal/open`, { confirmEarly: true })).status).toBe(204);
    const up = await b.clients[2].post(`/groups/${gb}/thanks`, { text: 'смотри', photo: jpegWithGps().toString('base64') });
    expect(up.status).toBe(204);
    const pairs = (await b.clients[0].get(`/groups/${gb}/reveal`)).json.pairs as any[];
    const withPhoto = pairs.find((p) => p.thanksPhotoUrl);
    expect(withPhoto.receiver.name).toBe(NAMES[2]);
    photoUrlB = withPhoto.thanksPhotoUrl;
    assignmentIdB = photoUrlB.match(/thanks\/([0-9a-f-]{36})\/photo/)![1];

    const raw = (c: Client, url: string) => c.app.request(url, { headers: c.cookie ? { cookie: c.cookie } : {} });
    for (const k of [0, 4]) {
      const res = await raw(b.clients[k], photoUrlB);
      expect(res.status).toBe(200);
      expect(res.headers.get('content-type')).toBe('image/jpeg');
      const bytes = Buffer.from(await res.arrayBuffer());
      expect(bytes.includes(Buffer.from('SECRETGPS'))).toBe(false);
      expect(bytes[0]).toBe(0xff);
    }
    // чужие: не участник, участник другой группы, аноним
    expect((await raw(outsider, photoUrlB)).status).toBe(404);
    expect((await raw(a.clients[1], photoUrlB)).status).toBe(404);
    expect((await raw(anon, photoUrlB)).status).toBe(401);
    // участник группы A просит фото группы B через СВОЮ группу: assignment чужой группы → 404, как и мусорный id
    const cross = await a.clients[1].get(`/groups/${a.group.id}/thanks/${assignmentIdB}/photo`);
    const junk = await a.clients[1].get(`/groups/${a.group.id}/thanks/not-a-uuid/photo`);
    expect(cross.status).toBe(404);
    expect(junk.status).toBe(404);
    expect(cross.text).toBe(junk.text);
  });

  it('stripJpegMeta по-прежнему экспортируется из нового файла и вырезает APP1', () => {
    const out = Buffer.from(stripJpegMeta(new Uint8Array(jpegWithGps())));
    expect(out.includes(Buffer.from('SECRETGPS'))).toBe(false);
    expect(out.includes(Buffer.from('JFIF'))).toBe(true);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
describe('жеребьёвка: проверка, запуск, отмена (draw.ts)', () => {
  it('отмена стирает пары: у участников снова 404, старые сообщения не появляются в новой жеребьёвке', async () => {
    const f = await drawnGroup();
    const g = f.group.id;
    expect((await f.clients[1].post(`/groups/${g}/chat/recipient`, { text: 'старое сообщение' })).status).toBe(201);
    expect((await f.clients[1].post(`/groups/${g}/draw/cancel`)).status).toBe(403);
    expect((await f.clients[0].post(`/groups/${g}/draw/cancel`)).status).toBe(200);
    for (const r of ['recipient', 'santa', 'chat/recipient', 'chat/santa']) {
      const res = await f.clients[1].get(`/groups/${g}/${r}`);
      expect([r, res.status, res.json?.error?.message]).toEqual([r, 404, NOT_DRAWN]);
    }
    // повторная проверка/жеребьёвка и чистый чат
    expect((await f.clients[0].post(`/groups/${g}/draw/check`)).status).toBe(200);
    expect((await f.clients[0].post(`/groups/${g}/draw`)).status).toBe(200);
    for (const side of ['recipient', 'santa']) {
      expect((await f.clients[1].get(`/groups/${g}/chat/${side}`)).json.messages).toEqual([]);
    }
    // после жеребьёвки check — 409
    expect((await f.clients[0].post(`/groups/${g}/draw/check`)).status).toBe(409);
    // повторная жеребьёвка — отказ
    expect((await f.clients[0].post(`/groups/${g}/draw`)).status).toBe(409);
  });

  it('лимит отмен: 6-я отмена за час — 429 (rateLimit перенесён вместе с ручкой)', async () => {
    const f = await drawnGroup();
    const g = f.group.id;
    const codes: number[] = [];
    for (let i = 0; i < 6; i++) {
      codes.push((await f.clients[0].post(`/groups/${g}/draw/cancel`)).status);
      if (i < 5) expect((await f.clients[0].post(`/groups/${g}/draw`)).status).toBe(200);
    }
    expect(codes).toEqual([200, 200, 200, 200, 200, 429]);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
describe('приглашения, список, состав (invites.ts, inviteList.ts, members.ts)', () => {
  it('GET /invites/:code открыт без входа, join — только после входа; предпросмотр не содержит состав', async () => {
    const f = await makeGroup(env.app, NAMES.slice(0, 3));
    const pv = await anon.get(`/invites/${f.group.inviteCode}`);
    expect(pv.status).toBe(200);
    expect(pv.json).toMatchObject({ groupId: f.group.id, status: 'open', isMember: false, memberCount: 3 });
    expect(pv.json.members).toBeUndefined();
    expect((await anon.post(`/invites/${f.group.inviteCode}/join`)).status).toBe(401);
    expect((await anon.get('/invites/ZZZZZZ')).status).toBe(404);
    // участник видит isMember
    expect((await f.clients[1].get(`/invites/${f.group.inviteCode}`)).json.isMember).toBe(true);
  });

  it('вступление: идемпотентно для участника, после жеребьёвки — 409, демо и настоящие не смешиваются', async () => {
    const f = await makeGroup(env.app, NAMES.slice(0, 3));
    expect((await f.clients[1].post(`/invites/${f.group.inviteCode}/join`)).json.groupId).toBe(f.group.id); // повтор
    const late = new Client(env.app, 'поздний');
    await late.register('Поздний');
    expect((await late.post(`/invites/${f.group.inviteCode}/join`)).status).toBe(200);
    expect((await f.clients[0].post(`/groups/${f.group.id}/draw`)).status).toBe(200);
    const later = new Client(env.app, 'позже');
    await later.register('Позже');
    const j = await later.post(`/invites/${f.group.inviteCode}/join`);
    expect(j.status).toBe(409);
    expect(j.json.error.code).toBe('already_drawn');
    expect((await later.get(`/groups/${f.group.id}`)).status).toBe(404); // и не стал участником

    // демо-аккаунт в настоящую группу — 403
    const users = (await new Client(env.app).get('/auth/mock-users')).json as { id: string; name: string }[];
    const demo = new Client(env.app, 'демо');
    expect((await demo.post('/auth/mock-login', { userId: users[0].id })).status).toBe(200);
    const g2 = await makeGroup(env.app, NAMES.slice(0, 3));
    expect((await demo.post(`/invites/${g2.group.inviteCode}/join`)).status).toBe(403);
    expect((await demo.get(`/groups/${g2.group.id}`)).status).toBe(404);
  });

  it('перевыпуск кода: старый перестаёт работать, новый работает, участники остаются; после жеребьёвки — 409', async () => {
    const f = await makeGroup(env.app, NAMES.slice(0, 3));
    const old = f.group.inviteCode;
    const r = await f.clients[0].post(`/groups/${f.group.id}/invite/reset`);
    expect(r.status).toBe(200);
    const fresh = r.json.group.inviteCode;
    expect(fresh).not.toBe(old);
    expect((await anon.get(`/invites/${old}`)).status).toBe(404);
    const newbie = new Client(env.app);
    await newbie.register('Новичок');
    expect((await newbie.post(`/invites/${old}/join`)).status).toBe(404);
    expect((await newbie.post(`/invites/${fresh}/join`)).status).toBe(200);
    expect((await f.clients[1].post(`/groups/${f.group.id}/invite/reset`)).status).toBe(403);
    expect((await f.clients[0].post(`/groups/${f.group.id}/draw`)).status).toBe(200);
    const late = await f.clients[0].post(`/groups/${f.group.id}/invite/reset`);
    expect(late.status).toBe(409);
  });

  it('список для организатора: /invites/import не перехватывается параметром, персональная ссылка занимается первым вступившим, чужой не видит коды', async () => {
    const f = await makeGroup(env.app, NAMES.slice(0, 3));
    const g = f.group.id;
    const imp = await f.clients[0].post(`/groups/${g}/invites/import`, { text: 'Иван Петров; ivan@corp.kz\nМария; +77010000000' });
    expect(imp.status).toBe(200);
    expect(imp.json.items).toHaveLength(2);
    const code = imp.json.items[0].code as string;
    expect(code).toHaveLength(8);
    // участник и чужой не видят список (а с ним персональные коды)
    for (const c of [f.clients[1], outsider]) {
      const res = await c.get(`/groups/${g}/invites`);
      expect(res.status).toBe(c === outsider ? 404 : 403);
      expect(res.text).not.toContain(code);
    }
    const a1 = new Client(env.app);
    await a1.register('Иван');
    const pv = await a1.get(`/invites/${code}`);
    expect(pv.json.personalName).toBe(imp.json.items[0].name);
    expect((await a1.post(`/invites/${code}/join`)).status).toBe(200);
    const b1 = new Client(env.app);
    await b1.register('Второй по ссылке');
    expect((await b1.post(`/invites/${code}/join`)).status).toBe(200); // ссылка не одноразовая…
    const list = (await f.clients[0].get(`/groups/${g}/invites`)).json;
    expect(list.items[0].joined).toBe(true);
    expect(list.items[0].joinedName).toBe('Иван'); // …но строку занял первый
    expect(list.joined).toBe(1);
    // после жеребьёвки импорт — 409; удаление строки чужим — запрещено
    expect((await f.clients[1].del(`/groups/${g}/invites/${list.items[1].id}`)).status).toBe(403);
    expect((await f.clients[0].del(`/groups/${g}/invites/${list.items[1].id}`)).json.items).toHaveLength(1);
    expect((await f.clients[0].del(`/groups/${g}/invites/not-a-uuid`)).status).toBe(404);
    expect((await f.clients[0].post(`/groups/${g}/draw`)).status).toBe(200);
    expect((await f.clients[0].post(`/groups/${g}/invites/import`, { text: 'Кто-то; a@b.kz' })).status).toBe(409);
  });

  it('удаление участников: сам выйти можно, чужого — только организатор, организатор не выходит, после жеребьёвки — 409', async () => {
    const f = await makeGroup(env.app, NAMES);
    const g = f.group.id;
    const [org, m1, m2, m3, m4] = f.clients;
    const [, u1, u2, u3] = f.users;
    expect((await m1.del(`/groups/${g}/members/${u2.id}`)).status).toBe(403); // чужого — нет
    expect((await outsider.del(`/groups/${g}/members/${u2.id}`)).status).toBe(404);
    expect((await org.del(`/groups/${g}/members/${f.users[0].id}`)).status).toBe(409); // организатор не выходит
    expect((await org.del(`/groups/${g}/members/not-a-uuid`)).status).toBe(404);
    expect((await org.del(`/groups/${g}/members/${UUID}`)).status).toBe(404); // не участник
    expect((await m1.del(`/groups/${g}/members/${u1.id}`)).status).toBe(204); // сам вышел
    expect((await m1.get(`/groups/${g}`)).status).toBe(404); // и потерял доступ ко всему
    expect((await m1.get(`/groups/${g}/chat/recipient`)).status).toBe(404);
    expect((await org.del(`/groups/${g}/members/${u2.id}`)).status).toBe(204); // организатор убрал
    expect((await m2.get(`/groups/${g}`)).status).toBe(404);
    expect(((await org.get(`/groups/${g}`)).json.members as unknown[]).length).toBe(3);
    expect((await org.post(`/groups/${g}/draw`)).status).toBe(200);
    expect((await m3.del(`/groups/${g}/members/${u3.id}`)).status).toBe(409);
    expect((await org.del(`/groups/${g}/members/${f.users[4].id}`)).status).toBe(409);
    void m4;
  });

  it('исключения: только организатор, чужие id отбрасываются, после жеребьёвки — 409', async () => {
    const f = await makeGroup(env.app, NAMES);
    const g = f.group.id;
    const [org] = f.clients;
    const ids = f.users.map((u) => u.id);
    const put = await org.put(`/groups/${g}/exclusions`, { pairs: [[ids[1], ids[2]], [ids[2], ids[1]], [ids[3], ids[3]], [ids[1], UUID]] });
    expect(put.status).toBe(200);
    expect(put.json.pairs).toHaveLength(1);
    expect((await org.get(`/groups/${g}/exclusions`)).json.pairs).toHaveLength(1);
    expect((await f.clients[1].get(`/groups/${g}/exclusions`)).status).toBe(403);
    expect((await f.clients[1].put(`/groups/${g}/exclusions`, { pairs: [] })).status).toBe(403);
    expect((await org.get(`/groups/${g}/exclusions`)).json.pairs).toHaveLength(1); // участник не стёр
    expect((await org.post(`/groups/${g}/draw`)).status).toBe(200);
    expect((await org.put(`/groups/${g}/exclusions`, { pairs: [] })).status).toBe(409);
    // исключение соблюдено: 1 не дарит 2 и наоборот
    const r1 = (await f.clients[1].recipientName(g));
    const r2 = (await f.clients[2].recipientName(g));
    expect(r1).not.toBe(NAMES[2]);
    expect(r2).not.toBe(NAMES[1]);
  });

  it('группа: PATCH и DELETE только организатор; DELETE после жеребьёвки — 409', async () => {
    const f = await makeGroup(env.app, NAMES.slice(0, 3));
    const g = f.group.id;
    expect((await f.clients[1].patch(`/groups/${g}`, { name: 'Взлом' })).status).toBe(403);
    expect((await f.clients[1].del(`/groups/${g}`)).status).toBe(403);
    expect((await f.clients[0].get(`/groups/${g}`)).json.group.name).toBe('Офис 2026');
    expect((await f.clients[0].post(`/groups/${g}/draw`)).status).toBe(200);
    expect((await f.clients[0].del(`/groups/${g}`)).status).toBe(409);
    const g2 = await makeGroup(env.app, NAMES.slice(0, 3));
    expect((await g2.clients[0].del(`/groups/${g2.group.id}`)).status).toBe(204);
    expect((await g2.clients[1].get(`/groups/${g2.group.id}`)).status).toBe(404);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
describe('демо-защита (forbidDemoGroupChange) пережила перенос в draw.ts и revealRoutes.ts', () => {
  it('в общей демо-группе нельзя отменить жеребьёвку, раскрыть раньше срока, переименовать и удалить', async () => {
    const list = (await new Client(env.app).get('/auth/mock-users')).json as { id: string; name: string }[];
    const cs: Client[] = [];
    for (const u of list.slice(0, 3)) {
      const c = new Client(env.app, u.name);
      expect((await c.post('/auth/mock-login', { userId: u.id })).status).toBe(200);
      cs.push(c);
    }
    const created = await cs[0].post('/groups', {
      name: 'Демо: страж',
      budget: 5000,
      currency: 'KZT',
      drawAt: new Date(Date.now() + 86400_000).toISOString(),
      exchangeDate: new Date(Date.now() + 7 * 86400_000).toISOString().slice(0, 10),
      tz: 'Asia/Almaty',
      autoDraw: false,
    });
    expect(created.status).toBe(201);
    const g = created.json.group.id as string;
    for (const c of cs.slice(1)) expect((await c.post(`/invites/${created.json.group.inviteCode}/join`)).status).toBe(200);
    expect((await cs[0].post(`/groups/${g}/draw`)).status).toBe(200);
    const note = (r: { status: number }) => r.status;
    expect(note(await cs[0].post(`/groups/${g}/draw/cancel`))).toBe(403);
    expect(note(await cs[0].post(`/groups/${g}/reveal/open`, { confirmEarly: true }))).toBe(403);
    expect(note(await cs[0].patch(`/groups/${g}`, { exchangeDate: new Date(Date.now() + 9 * 86400_000).toISOString().slice(0, 10) }))).toBe(403);
    expect(note(await cs[0].del(`/groups/${g}`))).toBe(403);
    expect((await cs[0].get(`/groups/${g}`)).json.group.status).toBe('drawn');
    // участник-демо в демо-группе не удаляется организатором
    expect(note(await cs[0].del(`/groups/${g}/members/${(await cs[1].get('/me')).json.id}`))).toBe(403); // демо-участники и боты не удаляются (проверка раньше статуса)
  });
});

// ---------------------------------------------------------------------------------------------------------------------
describe('порядок монтирования: статический путь не перехватывается параметризованным', () => {
  type Entry = { method: string; path: string };
  const entries = (): Entry[] => (env.app.routes as Entry[]).filter((r) => !r.path.includes('*'));
  const seg = (p: string) => p.split('/').filter(Boolean);

  it('для любых двух маршрутов одного метода более ранний с параметром не «накрывает» более поздний со статикой', () => {
    const es = entries();
    const shadows: string[] = [];
    for (let i = 0; i < es.length; i++) {
      for (let j = i + 1; j < es.length; j++) {
        const a = es[i], b = es[j];
        if (a.method !== b.method && a.method !== 'ALL') continue;
        if (a.path === b.path) continue;
        const sa = seg(a.path), sb = seg(b.path);
        if (sa.length !== sb.length) continue;
        let covers = true;
        let strictlyBroader = false;
        for (let k = 0; k < sa.length; k++) {
          const pa = sa[k].startsWith(':'), pb = sb[k].startsWith(':');
          if (pa && !pb) strictlyBroader = true;
          else if (!pa && pb) covers = false; // у раннего статика там, где у позднего параметр — не накрывает
          else if (!pa && !pb && sa[k] !== sb[k]) covers = false;
        }
        if (covers && strictlyBroader) shadows.push(`${a.method} ${a.path}  накрывает  ${b.method} ${b.path}`);
      }
    }
    expect([...new Set(shadows)]).toEqual([]);
  });

  it('каждая перенесённая ручка зарегистрирована ровно одним роутером (старая копия в groups.ts/pairs/routes.ts не осталась)', () => {
    // у ручки с requireAuth — две записи (middleware + обработчик), у открытой — одна; больше — значит дубль
    const count = new Map<string, number>();
    for (const e of entries()) count.set(`${e.method} ${e.path}`, (count.get(`${e.method} ${e.path}`) ?? 0) + 1);
    const dup = [...count].filter(([k, n]) => n > 2 && /\/api\/(groups|invites)/.test(k)).map(([k, n]) => `${k} ×${n}`);
    expect(dup).toEqual([]);
    const need = ['POST /api/groups/:id/chat/preview', 'POST /api/groups/:id/chat/:side', 'POST /api/groups/:id/invites/import', 'DELETE /api/groups/:id/invites/:inviteId', 'POST /api/groups/:id/recipient/ideas/translate', 'POST /api/groups/:id/reveal/open'];
    for (const n of need) expect(count.has(n), n).toBe(true);
    expect(count.get('GET /api/invites/:code')).toBe(1); // предпросмотр открыт без requireAuth
    expect(count.get('POST /api/invites/:code/join')).toBe(2);
  });

  it('статические пути отвечают своими обработчиками, а не соседним параметром', async () => {
    const g = drawn.group.id;
    const o = drawn.clients[0];
    // preview vs :side
    const pv = await o.post(`/groups/${g}/chat/preview`, { text: 'проверка' });
    expect(pv.status).toBe(200);
    expect(pv.json).toHaveProperty('masked');
    // invites/import vs invites/:inviteId (разные методы, но проверяем и DELETE по слову import)
    expect((await o.del(`/groups/${g}/invites/import`)).status).toBe(404);
    // /draw/check vs /draw/cancel vs /draw
    expect((await o.post(`/groups/${g}/draw/check`)).status).toBe(409); // группа уже разыграна — это ответ check, не draw
    // reveal/status vs reveal
    expect((await o.get(`/groups/${g}/reveal/status`)).json).not.toHaveProperty('pairs');
    // recipient/ideas/translate vs recipient/ideas
    expect((await o.post(`/groups/${g}/recipient/ideas/translate`)).json.error.code).toBe('conflict');
  });
});
