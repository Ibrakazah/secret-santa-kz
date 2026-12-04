// Фото подарка к благодарности (ADR-35): загрузка только автором и только после раскрытия, отдача только участникам группы.
import { describe, it, expect } from 'vitest';
import { eq } from 'drizzle-orm';
import { setup, makeGroup, seeded, Client } from './helpers';
import { thanks } from '../src/server/db/schema';

const T0 = new Date('2026-12-20T05:00:00Z');
const NAMES = ['Алия', 'Бекзат', 'Дана', 'Ерлан', 'Жанар'];

/** Похожий на JPEG буфер: SOI + APP0 (JFIF) + SOS + «данные скана» + EOI. Сервер проверяет сигнатуру, маркеры и размер. */
function fakeJpeg(size = 2048, extra: number[] = []) {
  const head = [0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 1, 1, 0, 0, 1, 0, 1, 0, 0, ...extra, 0xff, 0xda, 0x00, 0x08, 1, 1, 0, 0, 0x3f, 0];
  const b = Buffer.alloc(size, 0x42);
  b.set(head, 0);
  b.set([0xff, 0xd9], size - 2);
  return b;
}
const b64 = (b: Buffer) => b.toString('base64');

async function drawn() {
  const env = await setup({ rng: seeded(7), now: () => T0 });
  const g = await makeGroup(env.app, NAMES, { drawAt: '2026-12-21T05:00:00Z', exchangeDate: '2026-12-31', tz: 'Asia/Almaty' });
  expect((await g.clients[0].post(`/groups/${g.group.id}/draw`)).status).toBe(200);
  return { ...env, ...g };
}

/** Сырой GET (нужны байты и заголовки, а не текст). */
async function getRaw(c: Client, url: string) {
  return c.app.request(url, { headers: c.cookie ? { cookie: c.cookie } : {} });
}

describe('фото к благодарности', () => {
  it('до раскрытия загрузить нельзя (409), в базе ничего не появляется', async () => {
    const { clients, group, db } = await drawn();
    const r = await clients[2].post(`/groups/${group.id}/thanks`, { text: 'Спасибо', photo: b64(fakeJpeg()) });
    expect(r.status).toBe(409);
    expect(await db.select().from(thanks)).toHaveLength(0);
  });

  it('не-JPEG и битый base64 → 400; больше 300 КБ → 413; фото не сохраняется', async () => {
    const { clients, group, db } = await drawn();
    await clients[0].post(`/groups/${group.id}/reveal/open`, { confirmEarly: true });
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
    expect((await clients[2].post(`/groups/${group.id}/thanks`, { text: 'Спасибо', photo: b64(png) })).status).toBe(400);
    // HTML с «JPEG-началом», но без конца JPEG — тоже нет
    const html = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.from('<script>alert(1)</script>')]);
    expect((await clients[2].post(`/groups/${group.id}/thanks`, { text: 'Спасибо', photo: b64(html) })).status).toBe(400);
    expect((await clients[2].post(`/groups/${group.id}/thanks`, { text: 'Спасибо', photo: 'не base64!' })).status).toBe(400);
    expect((await clients[2].post(`/groups/${group.id}/thanks`, { text: 'Спасибо', photo: '' })).status).toBe(400);
    const big = await clients[2].post(`/groups/${group.id}/thanks`, { text: 'Спасибо', photo: b64(fakeJpeg(300 * 1024 + 1)) });
    expect(big.status).toBe(413);
    // совсем огромное тело отсекается до разбора
    expect((await clients[2].post(`/groups/${group.id}/thanks`, { text: 'Спасибо', photo: 'A'.repeat(800_000) })).status).toBe(413);
    expect(await db.select().from(thanks)).toHaveLength(0);
    // ровно 300 КБ — можно
    expect((await clients[2].post(`/groups/${group.id}/thanks`, { text: 'Спасибо', photo: b64(fakeJpeg(300 * 1024)) })).status).toBe(204);
  });

  it('после раскрытия участник получает фото с безопасными заголовками; в JSON только адрес', async () => {
    const { clients, group } = await drawn();
    await clients[0].post(`/groups/${group.id}/reveal/open`, { confirmEarly: true });
    const jpeg = fakeJpeg(4096);
    expect((await clients[2].post(`/groups/${group.id}/thanks`, { text: 'Спасибо, Санта!', photo: b64(jpeg) })).status).toBe(204);

    const rv = await clients[4].get(`/groups/${group.id}/reveal`);
    expect(rv.text).not.toContain(b64(jpeg).slice(0, 40)); // байтов фото в JSON нет
    const pair = rv.json.pairs.find((p: any) => p.receiver.name === 'Дана');
    expect(pair.thanks).toBe('Спасибо, Санта!');
    expect(pair.thanksPhotoUrl).toMatch(new RegExp(`^/api/groups/${group.id}/thanks/[0-9a-f-]{36}/photo\\?v=[0-9a-f]{12}$`));
    for (const p of rv.json.pairs.filter((p: any) => p !== pair)) expect(p.thanksPhotoUrl).toBeNull();

    for (const c of clients) {
      const res = await getRaw(c, pair.thanksPhotoUrl);
      expect(res.status).toBe(200);
      expect(res.headers.get('content-type')).toBe('image/jpeg');
      expect(res.headers.get('x-content-type-options')).toBe('nosniff');
      expect(res.headers.get('cache-control')).toMatch(/^private/);
      expect(Buffer.from(await res.arrayBuffer()).equals(jpeg)).toBe(true);
    }
  });

  it('чужой пользователь и чужая группа → 404; без входа → 401; чужой id в своей группе → 404', async () => {
    const { clients, group, app } = await drawn();
    await clients[0].post(`/groups/${group.id}/reveal/open`, { confirmEarly: true });
    await clients[2].post(`/groups/${group.id}/thanks`, { text: 'Спасибо', photo: b64(fakeJpeg()) });
    const url = (await clients[1].get(`/groups/${group.id}/reveal`)).json.pairs.find((p: any) => p.thanksPhotoUrl).thanksPhotoUrl as string;
    const thanksId = url.split('/')[5];

    const stranger = new Client(app, 'Чужой');
    await stranger.register('Чужой');
    expect((await getRaw(stranger, url)).status).toBe(404);
    expect((await getRaw(new Client(app), url)).status).toBe(401);

    // участник другой группы не достанет фото, подставив её id в свой адрес
    const other = await makeGroup(app, ['Зарина', 'Ислам', 'Камила'], { drawAt: '2026-12-21T05:00:00Z', exchangeDate: '2026-12-31', tz: 'Asia/Almaty' });
    await other.clients[0].post(`/groups/${other.group.id}/draw`);
    await other.clients[0].post(`/groups/${other.group.id}/reveal/open`, { confirmEarly: true });
    expect((await getRaw(other.clients[0], `/api/groups/${other.group.id}/thanks/${thanksId}/photo`)).status).toBe(404);
    expect((await getRaw(other.clients[0], url)).status).toBe(404);
    // мусорный и несуществующий id
    expect((await getRaw(clients[1], `/api/groups/${group.id}/thanks/xyz/photo`)).status).toBe(404);
    expect((await getRaw(clients[1], `/api/groups/${group.id}/thanks/00000000-0000-4000-8000-000000000000/photo`)).status).toBe(404);
  });

  it('фото может приложить только автор благодарности (получатель своей пары)', async () => {
    const { clients, group, db } = await drawn();
    await clients[0].post(`/groups/${group.id}/reveal/open`, { confirmEarly: true });
    await clients[2].post(`/groups/${group.id}/thanks`, { text: 'Спасибо' });
    // каждый пишет только в свою пару: чужое фото в строку Даны не попадает
    expect((await clients[3].post(`/groups/${group.id}/thanks`, { text: 'Моё', photo: b64(fakeJpeg(1000)) })).status).toBe(204);
    const rows = await db.select().from(thanks);
    expect(rows).toHaveLength(2);
    const dana = rows.find((r) => r.text === 'Спасибо')!;
    expect(dana.photo).toBeNull();
    // не участник группы → 404
    const stranger = new Client(clients[0].app, 'Чужой');
    await stranger.register('Чужой');
    expect((await stranger.post(`/groups/${group.id}/thanks`, { text: 'x', photo: b64(fakeJpeg()) })).status).toBe(404);
  });

  it('до раскрытия фото не отдаётся даже по угаданному адресу (409)', async () => {
    const { clients, group } = await drawn();
    expect((await getRaw(clients[1], `/api/groups/${group.id}/thanks/00000000-0000-4000-8000-000000000000/photo`)).status).toBe(409);
  });

  it('без photo фото сохраняется, null убирает; удаление аккаунта автора стирает фото', async () => {
    const { clients, group, db } = await drawn();
    await clients[0].post(`/groups/${group.id}/reveal/open`, { confirmEarly: true });
    await clients[2].post(`/groups/${group.id}/thanks`, { text: 'Раз', photo: b64(fakeJpeg()) });
    await clients[2].post(`/groups/${group.id}/thanks`, { text: 'Два' });
    let [row] = await db.select().from(thanks);
    expect(row.text).toBe('Два');
    expect(row.photo?.length).toBe(2048);
    await clients[2].post(`/groups/${group.id}/thanks`, { text: 'Три', photo: null });
    [row] = await db.select().from(thanks);
    expect(row.photo).toBeNull();

    await clients[2].post(`/groups/${group.id}/thanks`, { text: 'Четыре', photo: b64(fakeJpeg()) });
    expect((await clients[2].del('/me')).status).toBe(204);
    [row] = await db.select().from(thanks).where(eq(thanks.text, 'Четыре'));
    expect(row.photo).toBeNull();
  });

  it('сервер вырезает EXIF и комментарии (геометка автора не уходит группе), JFIF оставляет', async () => {
    const { clients, group, db } = await drawn();
    await clients[0].post(`/groups/${group.id}/reveal/open`, { confirmEarly: true });
    const gps = [...Buffer.from('Exif\0\0GPSLatitude=43.2')];
    const exif = [0xff, 0xe1, 0, gps.length + 2, ...gps];
    const com = [0xff, 0xfe, 0, 7, ...Buffer.from('hello')];
    const r = await clients[2].post(`/groups/${group.id}/thanks`, { text: 'Спасибо', photo: b64(fakeJpeg(2048, [...exif, ...com])) });
    expect(r.status).toBe(204);
    const [row] = await db.select().from(thanks);
    const saved = Buffer.from(row.photo as Uint8Array);
    expect(saved.includes(Buffer.from('GPSLatitude'))).toBe(false);
    expect(saved.includes(Buffer.from('hello'))).toBe(false);
    expect(saved.includes(Buffer.from('JFIF'))).toBe(true);
    expect(saved.length).toBe(2048 - exif.length - com.length);
    // обрыв внутри сегмента — 400, а не сохранение мусора
    const broken = Buffer.from([0xff, 0xd8, 0xff, 0xe1, 0x7f, 0xff, 0x00, 0xff, 0xd9]);
    expect((await clients[2].post(`/groups/${group.id}/thanks`, { text: 'x', photo: b64(broken) })).status).toBe(400);
  });
});
