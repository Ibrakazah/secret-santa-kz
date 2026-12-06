// Благодарность Санте после раскрытия: текст и необязательное фото (JPEG без метаданных).
import { Hono } from 'hono';
import { and, eq } from 'drizzle-orm';
import { ThanksInput } from '../../shared/api.js';
import { assignments, thanks, THANKS_PHOTO_MAX } from '../db/schema.js';
import { body, requireAuth, loadMember, notFound, HttpError, isUuid, type AppEnv } from '../http.js';
import { asReceiver } from './store.js';
import { revealIfDue } from './reveal.js';

export const thanksRoutes = new Hono<AppEnv>();

const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;
/** Фото в base64 — до ~410 КБ JSON; с запасом на текст. */
const THANKS_BODY_MAX = 700_000;
const TOO_BIG = 'Фото слишком большое: не больше 300 КБ';

/** base64 → байты JPEG. Сервер не перекодирует картинку: проверяет размер и сигнатуру (SOI FF D8 FF в начале, EOI FF D9 в конце). */
function decodeThanksPhoto(b64: string): Uint8Array {
  const s = b64.replace(/\s+/g, '');
  if (!s || s.length % 4 !== 0 || !BASE64.test(s)) throw new HttpError(400, 'validation', 'Фото повреждено: ожидается JPEG');
  const bytes = new Uint8Array(Buffer.from(s, 'base64'));
  if (bytes.length > THANKS_PHOTO_MAX) throw new HttpError(413, 'validation', TOO_BIG);
  const n = bytes.length;
  const jpeg = n >= 4 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff && bytes[n - 2] === 0xff && bytes[n - 1] === 0xd9;
  if (!jpeg) throw new HttpError(400, 'validation', 'Подходит только фото в формате JPEG');
  return stripJpegMeta(bytes);
}

/**
 * Убирает из JPEG метаданные: EXIF и XMP (APP1, там геометка и модель телефона), прочие APPn и комментарии.
 * Браузер и так перекодирует фото через canvas, но сервер не полагается на клиента: геометка автора не должна уйти группе.
 * Оставляем APP0 (JFIF) и APP14 (Adobe: от него зависят цвета). После начала скана (SOS) байты копируются как есть.
 */
export function stripJpegMeta(b: Uint8Array): Uint8Array {
  const bad = () => new HttpError(400, 'validation', 'Фото повреждено: ожидается JPEG');
  const segments: Uint8Array[] = [b.subarray(0, 2)];
  let i = 2;
  while (i < b.length) {
    if (b[i] !== 0xff) throw bad();
    const marker = b[i + 1];
    if (marker === 0xff) { i++; continue; } // заполняющие байты перед маркером
    if (marker === 0xd9) { segments.push(b.subarray(i)); break; }
    if (marker >= 0xd0 && marker <= 0xd7) throw bad(); // RSTn вне скана
    if (i + 4 > b.length) throw bad();
    const len = (b[i + 2] << 8) | b[i + 3];
    if (len < 2 || i + 2 + len > b.length) throw bad();
    const end = i + 2 + len;
    if (marker === 0xda) { segments.push(b.subarray(i)); break; } // SOS: дальше данные скана до конца файла
    const isMeta = (marker >= 0xe1 && marker <= 0xef && marker !== 0xee) || marker === 0xfe;
    if (!isMeta) segments.push(b.subarray(i, end));
    i = end;
  }
  const out = new Uint8Array(segments.reduce((n, s) => n + s.length, 0));
  let at = 0;
  for (const s of segments) { out.set(s, at); at += s.length; }
  return out;
}

thanksRoutes.post('/groups/:id/thanks', requireAuth, async (c) => {
  // Явно большое тело отсекаем до разбора JSON (Hono кеширует текст тела, body() прочтёт его же).
  if (Number(c.req.header('content-length') ?? 0) > THANKS_BODY_MAX || (await c.req.text()).length > THANKS_BODY_MAX) {
    throw new HttpError(413, 'validation', TOO_BIG);
  }
  const input = await body(c, ThanksInput);
  const { db, now } = c.get('deps');
  const me = c.get('user').id;
  const { group: loaded } = await loadMember(db, c.req.param('id'), me);
  const group = await revealIfDue(db, loaded, now());
  if (group.status !== 'revealed') throw new HttpError(409, 'not_revealed', 'Благодарность можно отправить после раскрытия');
  const pair = await asReceiver(db, group.id, me);
  if (!pair) throw notFound();
  // photo не передано — фото не трогаем; null — убираем; строка — заменяем.
  const photo = input.photo === undefined ? undefined : input.photo === null ? null : decodeThanksPhoto(input.photo);
  const set = photo === undefined ? { text: input.text } : { text: input.text, photo };
  await db.insert(thanks).values({ assignmentId: pair.id, ...set }).onConflictDoUpdate({ target: thanks.assignmentId, set });
  return c.body(null, 204);
});

// Фото благодарности: только участникам группы и только после раскрытия. Чужая/несуществующая группа и чужой id — одинаковый 404.
thanksRoutes.get('/groups/:id/thanks/:thanksId/photo', requireAuth, async (c) => {
  const { db, now } = c.get('deps');
  const { group: loaded } = await loadMember(db, c.req.param('id'), c.get('user').id);
  const group = await revealIfDue(db, loaded, now());
  if (group.status !== 'revealed') throw new HttpError(409, 'not_revealed', 'Раскрытие ещё не открыто');
  const thanksId = c.req.param('thanksId');
  if (!isUuid(thanksId)) throw notFound();
  const [row] = await db
    .select({ photo: thanks.photo })
    .from(thanks)
    .innerJoin(assignments, eq(assignments.id, thanks.assignmentId))
    .where(and(eq(thanks.assignmentId, thanksId), eq(assignments.groupId, group.id)));
  if (!row?.photo) throw notFound();
  return c.body(row.photo as Uint8Array<ArrayBuffer>, 200, {
    'Content-Type': 'image/jpeg',
    'Content-Length': String(row.photo.length),
    'X-Content-Type-Options': 'nosniff',
    // Адрес содержит версию (?v=), поэтому браузер может держать фото у себя; общим кешам — нельзя.
    'Cache-Control': 'private, max-age=86400',
    'Content-Disposition': 'inline',
  });
});
