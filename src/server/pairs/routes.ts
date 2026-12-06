// Всё, что касается пар. Инварианты анонимности — PLAN.md, раздел «Инварианты».
import { Hono } from 'hono';
import { and, eq, gt, sql, asc } from 'drizzle-orm';
import {
  FlagInput, ChatSide, SendMessageInput, RevealOpenInput, ThanksInput,
  type Recipient, type SantaInfo, type Progress, type Message, type ChatPage, type RevealResult, type ChatPreview, type SuggestResult,
} from '../../shared/api.js';
import { redactIdentity } from '../../shared/redact.js';
import { effectiveRevealAt } from '../../shared/time.js';
import { inArray } from 'drizzle-orm';
import { assignments, memberships, users, messages, groups, thanks, THANKS_PHOTO_MAX } from '../db/schema.js';
import {
  body, requireAuth, loadMember, loadOrganizer, notFound, conflict, forbidden, HttpError,
  rateLimit, todayIn, isUuid, type AppEnv,
} from '../http.js';
import { loadWishlist } from '../routes/wishlist.js';
import type { DBorTx } from '../db/index.js';
import { onMessage, onReminder } from '../notify/events.js';
import { asGiver, asReceiver } from './store.js';
import { translateIdeas, giftIdeas } from '../ai/ideas.js';
import { botReceives, botReply, botSantaBuys } from './bots.js';
import { DEMO_FINALE_NAME, forbidDemoGroupChange } from '../bots/demoGuard.js';
import { groupNames } from './redact.js';
import { revealIfDue, revealNow, revealStatus } from './reveal.js';
import { guessBoard } from './guess.js';
import { suggestForRequest } from '../ideas/service.js';
import { asLang } from '../i18n.js';

export const pairsRoutes = new Hono<AppEnv>();

const GONE_NAME = 'Удалённый участник';

async function userCard(db: any, userId: string) {
  const [u] = await db.select({ name: users.name, avatar: users.avatar, deletedAt: users.deletedAt }).from(users).where(eq(users.id, userId));
  return { name: u?.deletedAt ? GONE_NAME : u?.name ?? GONE_NAME, avatar: u?.avatar ?? 'gift', gone: !!u?.deletedAt };
}

// ---------- кому я дарю ----------
pairsRoutes.get('/groups/:id/recipient', requireAuth, async (c) => {
  const { db } = c.get('deps');
  const me = c.get('user').id;
  const { group } = await loadMember(db, c.req.param('id'), me);
  const a = await asGiver(db, group.id, me);
  if (!a) throw notFound('Жеребьёвка ещё не проведена');
  const card = await userCard(db, a.receiverId);
  const out: Recipient = { ...card, avatar: card.avatar as any, wishlist: await loadWishlist(db, group.id, a.receiverId) };
  return c.json(out);
});

// ---------- статусы ----------
pairsRoutes.post('/groups/:id/bought', requireAuth, async (c) => {
  const { value } = await body(c, FlagInput);
  const { db } = c.get('deps');
  const me = c.get('user').id;
  const { group } = await loadMember(db, c.req.param('id'), me);
  if (!(await asGiver(db, group.id, me))) throw notFound('Жеребьёвка ещё не проведена');
  await db.transaction(async (tx: any) => {
    await tx.update(memberships).set({ bought: value }).where(and(eq(memberships.groupId, group.id), eq(memberships.userId, me)));
    await botReceives(tx, group.id, me, value); // если получатель — бот организатора, он «получает» подарок
  });
  return c.body(null, 204);
});

pairsRoutes.post('/groups/:id/received', requireAuth, async (c) => {
  const { value } = await body(c, FlagInput);
  const { db } = c.get('deps');
  const me = c.get('user').id;
  const { group } = await loadMember(db, c.req.param('id'), me);
  if (!(await asReceiver(db, group.id, me))) throw notFound('Жеребьёвка ещё не проведена');
  await db.update(memberships).set({ received: value }).where(and(eq(memberships.groupId, group.id), eq(memberships.userId, me)));
  return c.body(null, 204);
});

pairsRoutes.get('/groups/:id/santa', requireAuth, async (c) => {
  const { db } = c.get('deps');
  const me = c.get('user').id;
  const { group } = await loadMember(db, c.req.param('id'), me);
  const a = await asReceiver(db, group.id, me);
  if (!a) throw notFound('Жеребьёвка ещё не проведена');
  const [m] = await db
    .select({ bought: memberships.bought })
    .from(memberships)
    .where(and(eq(memberships.groupId, group.id), eq(memberships.userId, a.giverId)));
  // santaGone всегда false: признак «мой Санта удалился» + видимый в списке удалённый участник = личность Санты.
  // santaBought тоже не зависит от ghost: удаление аккаунта не сбрасывает bought, и ответ до и после удаления Санты одинаковый
  // (иначе true → false в момент появления «Удалённого участника» выдал бы, кто Санта).
  const out: SantaInfo = { santaBought: !!m?.bought, santaGone: false };
  // Санта-бот «купит» подарок после первого запроса ОРГАНИЗАТОРА (демо). У остальных получателей флаг от запросов не зависит:
  // иначе перескок false → true выдал бы, что их Санта — бот.
  if (group.organizerId === me) await botSantaBuys(db, a);
  return c.json(out);
});

// Только агрегаты: поштучные «кто не купил» + «кто не получил» выдают пары (инвариант №4).
pairsRoutes.get('/groups/:id/progress', requireAuth, async (c) => {
  const { db } = c.get('deps');
  const { group } = await loadOrganizer(db, c.req.param('id'), c.get('user').id);
  // Призраки (удалённые аккаунты) тоже не считаются: они уже не отметят «куплено/получено», и счётчик застрял бы на N−1 из N.
  // Боты не считаются: их «куплено/получено» выставляются автоматически и выдали бы, что бот — чей-то Санта (или получатель).
  const [r] = await db
    .select({
      total: sql<number>`count(*)::int`,
      bought: sql<number>`count(*) filter (where ${memberships.bought})::int`,
      received: sql<number>`count(*) filter (where ${memberships.received})::int`,
    })
    .from(memberships)
    .innerJoin(users, eq(users.id, memberships.userId))
    .where(and(eq(memberships.groupId, group.id), eq(users.isBot, false), eq(memberships.ghost, false)));
  const out: Progress = { total: Number(r.total), bought: Number(r.bought), received: Number(r.received) };
  return c.json(out);
});

// ---------- чат ----------
async function thread(c: any) {
  const side = ChatSide.safeParse(c.req.param('side'));
  if (!side.success) throw notFound();
  const { db } = c.get('deps');
  const me = c.get('user').id;
  const { group } = await loadMember(db, c.req.param('id'), me);
  const a = side.data === 'recipient' ? await asGiver(db, group.id, me) : await asReceiver(db, group.id, me);
  if (!a) throw notFound('Жеребьёвка ещё не проведена');
  return { group, a, iAmGiver: side.data === 'recipient', db, me };
}

// Строго 4 поля — ни автора, ни id треда (инвариант №3).
// masked/hidden — только если что-то скрыто (иначе ровно 4 поля). Текст в базе уже очищен при отправке; на чтении чистим ещё раз
// (старые сообщения до появления скрытия, переименование участника) — это идемпотентно: «▒▒▒» не содержит букв.
const toMessage = (m: typeof messages.$inferSelect, iAmGiver: boolean, names: string[]): Message => {
  const r = redactIdentity(m.body, names);
  const hidden = m.masked + r.count;
  return {
    seq: m.seq,
    mine: m.fromGiver === iAmGiver,
    text: r.text,
    at: m.createdAt.toISOString(),
    ...(hidden > 0 ? { masked: true as const, hidden } : {}),
  };
};

// Предпросмотр скрытия до отправки: ничего не сохраняется. Нужен любому участнику, у которого есть пара (как и сам чат).
pairsRoutes.post('/groups/:id/chat/preview', requireAuth, async (c) => {
  const { text } = await body(c, SendMessageInput);
  const { db, now } = c.get('deps');
  const me = c.get('user').id;
  const { group } = await loadMember(db, c.req.param('id'), me);
  await rateLimit(db, `chatprev:${me}`, 120, 60, now());
  const r = redactIdentity(text, await groupNames(db, group.id));
  const out: ChatPreview = { text: r.text, masked: r.masked, hidden: r.count };
  return c.json(out);
});

pairsRoutes.get('/groups/:id/chat/:side', requireAuth, async (c) => {
  const { group, a, iAmGiver, db, me } = await thread(c);
  const after = Math.max(0, Number(c.req.query('after') ?? 0) || 0);
  const rows = await db
    .select()
    .from(messages)
    .where(and(eq(messages.assignmentId, a.id), gt(messages.seq, after)))
    .orderBy(asc(messages.seq))
    .limit(200);
  const maxSeq = rows.length ? rows[rows.length - 1].seq : 0;
  // помечаем прочитанным только когда тред реально открыт (фоновый опрос бейджей не должен «читать» за человека)
  if (maxSeq && c.req.query('read') === '1') {
    await db
      .update(assignments)
      .set(iAmGiver ? { giverLastReadSeq: sql`greatest(${assignments.giverLastReadSeq}, ${maxSeq})` } : { receiverLastReadSeq: sql`greatest(${assignments.receiverLastReadSeq}, ${maxSeq})` })
      .where(eq(assignments.id, a.id));
  }
  // непрочитанное во втором моём треде (для бейджа на соседней вкладке)
  const other = iAmGiver ? await asReceiver(db, group.id, me) : await asGiver(db, group.id, me);
  let unreadOther = 0;
  if (other) {
    const otherIAmGiver = !iAmGiver;
    const lastRead = otherIAmGiver ? other.giverLastReadSeq : other.receiverLastReadSeq;
    const [r] = await db
      .select({ n: sql<number>`count(*)::int` })
      .from(messages)
      .where(and(eq(messages.assignmentId, other.id), gt(messages.seq, lastRead), eq(messages.fromGiver, !otherIAmGiver)));
    unreadOther = Number(r.n);
  }
  const [fresh] = await db.select().from(assignments).where(eq(assignments.id, a.id));
  const myLast = iAmGiver ? fresh.giverLastReadSeq : fresh.receiverLastReadSeq;
  const [u] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(messages)
    .where(and(eq(messages.assignmentId, a.id), gt(messages.seq, myLast), eq(messages.fromGiver, !iAmGiver)));
  if (!iAmGiver && group.organizerId === me) await botSantaBuys(db, a);
  const names = await groupNames(db, group.id);
  const out: ChatPage = { messages: rows.map((m: typeof messages.$inferSelect) => toMessage(m, iAmGiver, names)), unread: Number(u.n), unreadOther };
  return c.json(out);
});

pairsRoutes.post('/groups/:id/chat/:side', requireAuth, async (c) => {
  const { text } = await body(c, SendMessageInput);
  const { group, a, iAmGiver, db, me } = await thread(c);
  const { now } = c.get('deps');
  await rateLimit(db, `chat:${me}`, 20, 60, now());
  const receiverName = (await userCard(db, a.receiverId)).name;
  // Имена, телефоны, @ники и ссылки скрываются ДО записи: оригинал нигде не хранится, а уведомления текст сообщения не содержат вовсе.
  const names = await groupNames(db, group.id);
  const clean = redactIdentity(text, names);
  const msg = await db.transaction(async (tx: any) => {
    await tx.select({ id: assignments.id }).from(assignments).where(eq(assignments.id, a.id)).for('update');
    const [{ next }] = await tx
      .select({ next: sql<number>`coalesce(max(${messages.seq}), 0) + 1` })
      .from(messages)
      .where(eq(messages.assignmentId, a.id));
    const [row] = await tx
      .insert(messages)
      .values({ assignmentId: a.id, seq: Number(next), fromGiver: iAmGiver, body: clean.text, masked: clean.count })
      .returning();
    await tx
      .update(assignments)
      .set(iAmGiver ? { giverLastReadSeq: Number(next) } : { receiverLastReadSeq: Number(next) })
      .where(eq(assignments.id, a.id));
    await onMessage(tx, group, a, iAmGiver, receiverName, now());
    if (iAmGiver) await botReply(tx, group, a, now(), clean.text); // получатель-бот отвечает по смыслу, до 6 раз
    return row;
  });
  return c.json(toMessage(msg, iAmGiver, names), 201);
});

// ---------- раскрытие ----------
// Единое для всех: в group.revealAt или по кнопке организатора. До этого пары не видит никто (см. docs/DECISIONS.md, ADR-31).
pairsRoutes.get('/groups/:id/reveal/status', requireAuth, async (c) => {
  const { db, now } = c.get('deps');
  const { group } = await loadMember(db, c.req.param('id'), c.get('user').id);
  const fresh = await revealIfDue(db, group, now());
  return c.json(revealStatus(fresh, now()));
});

// Устарело: согласие по парам больше не влияет на раскрытие (раскрываются все сразу). Ручка оставлена, чтобы старые клиенты не падали.
pairsRoutes.post('/groups/:id/reveal/consent', requireAuth, async (c) => {
  const { value } = await body(c, FlagInput);
  const { db, now } = c.get('deps');
  const me = c.get('user').id;
  const { group: loaded } = await loadMember(db, c.req.param('id'), me);
  const group = await revealIfDue(db, loaded, now());
  if (group.status === 'revealed') throw conflict('Раскрытие уже открыто — решение изменить нельзя');
  await db.update(memberships).set({ revealConsent: value }).where(and(eq(memberships.groupId, group.id), eq(memberships.userId, me)));
  return c.body(null, 204);
});

// «Раскрыть сейчас» — для всех сразу. Раньше назначенного времени — только с подтверждением.
pairsRoutes.post('/groups/:id/reveal/open', requireAuth, async (c) => {
  const { confirmEarly } = await body(c, RevealOpenInput);
  const { db, now } = c.get('deps');
  const { group: loaded } = await loadOrganizer(db, c.req.param('id'), c.get('user').id);
  const group = await revealIfDue(db, loaded, now());
  if (group.status === 'open') throw conflict('Сначала проведите жеребьёвку');
  if (group.status === 'revealed') return c.body(null, 204);
  if (now().getTime() < effectiveRevealAt(group).getTime()) {
    if (group.name !== DEMO_FINALE_NAME) await forbidDemoGroupChange(db, group.id); // общая демо-группа раскрывается только по расписанию
    if (!confirmEarly) throw conflict('Время раскрытия ещё не наступило. Раскрыть всем раньше?', 'conflict');
  }
  await revealNow(db, group.id, now());
  return c.body(null, 204);
});

pairsRoutes.get('/groups/:id/reveal', requireAuth, async (c) => {
  const { db, now } = c.get('deps');
  const { group: loaded } = await loadMember(db, c.req.param('id'), c.get('user').id);
  const group = await revealIfDue(db, loaded, now());
  // До раскрытия — ни одной пары, только время (даже организатору).
  if (group.status !== 'revealed') {
    throw new HttpError(409, 'not_revealed', 'Раскрытие ещё не открыто', { revealAt: effectiveRevealAt(group).toISOString() });
  }
  // Раскрыто всё сразу: вся цепочка «Санта → получатель» одним списком — в этом и смысл раскрытия.
  // Само фото не читаем: только признак и длину (как версию адреса, чтобы замена фото не застряла в кеше браузера).
  const rows = await db
    .select({ a: assignments, thanks: thanks.text, photoVer: sql<string | null>`left(md5(${thanks.photo}), 12)` })
    .from(assignments)
    .leftJoin(thanks, eq(thanks.assignmentId, assignments.id))
    .where(eq(assignments.groupId, group.id));
  const ids = [...new Set(rows.flatMap((r) => [r.a.giverId, r.a.receiverId]))];
  const cards = new Map<string, { name: string; avatar: string }>();
  const bots = new Set<string>();
  if (ids.length) {
    for (const u of await db.select({ id: users.id, name: users.name, avatar: users.avatar, deletedAt: users.deletedAt, isBot: users.isBot }).from(users).where(inArray(users.id, ids))) {
      cards.set(u.id, { name: u.deletedAt ? GONE_NAME : u.name, avatar: u.avatar });
      if (u.isBot) bots.add(u.id);
    }
  }
  const meId = c.get('user').id;
  const board = await guessBoard(db, group.id);
  for (const g of board.byReceiver.values()) {
    if (!cards.has(g.guessId)) {
      const [u] = await db.select({ name: users.name, avatar: users.avatar, deletedAt: users.deletedAt }).from(users).where(eq(users.id, g.guessId));
      if (u) cards.set(g.guessId, { name: u.deletedAt ? GONE_NAME : u.name, avatar: u.avatar });
    }
  }
  const card = (id: string) => {
    const x = cards.get(id);
    return { name: x?.name ?? GONE_NAME, avatar: (x?.avatar ?? 'gift') as any };
  };
  const pairs: RevealResult['pairs'] = rows.map(({ a, thanks: t, photoVer }) => ({
    giver: card(a.giverId),
    receiver: card(a.receiverId),
    thanks: t ?? null,
    thanksPhotoUrl: t != null && photoVer != null ? `/api/groups/${group.id}/thanks/${a.id}/photo?v=${photoVer}` : null,
    toMe: a.receiverId === meId,
    guess: (() => {
      const g = board.byReceiver.get(a.receiverId);
      if (g) return { ...card(g.guessId), right: g.right };
      // бот гадать не умеет: «не стал(а) гадать» про бота звучит странно — поле опускаем
      return bots.has(a.receiverId) ? undefined : null;
    })(),
  }));
  pairs.sort((x, y) => x.giver.name.localeCompare(y.giver.name, 'ru'));
  const out: RevealResult = {
    pairs,
    someHidden: false,
    revealedAt: group.revealedAt ? group.revealedAt.toISOString() : null,
    guesses: { guessed: board.guessed, right: board.right },
  };
  return c.json(out);
});

const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;

/** base64 → байты JPEG. Сервер не перекодирует картинку: проверяет размер и сигнатуру (SOI FF D8 FF в начале, EOI FF D9 в конце). */
function decodeThanksPhoto(b64: string): Uint8Array {
  const s = b64.replace(/\s+/g, '');
  if (!s || s.length % 4 !== 0 || !BASE64.test(s)) throw new HttpError(400, 'validation', 'Фото повреждено: ожидается JPEG');
  const bytes = new Uint8Array(Buffer.from(s, 'base64'));
  if (bytes.length > THANKS_PHOTO_MAX) throw new HttpError(413, 'validation', 'Фото слишком большое: не больше 300 КБ');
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
  const out: Uint8Array[] = [b.subarray(0, 2)];
  let i = 2;
  while (i < b.length) {
    if (b[i] !== 0xff) throw bad();
    const m = b[i + 1];
    if (m === 0xff) { i++; continue; } // заполняющие байты перед маркером
    if (m === 0xd9) { out.push(b.subarray(i)); break; }
    if (m >= 0xd0 && m <= 0xd7) throw bad(); // RSTn вне скана
    if (i + 4 > b.length) throw bad();
    const len = (b[i + 2] << 8) | b[i + 3];
    if (len < 2 || i + 2 + len > b.length) throw bad();
    const end = i + 2 + len;
    if (m === 0xda) { out.push(b.subarray(i)); break; } // SOS: дальше данные скана до конца файла
    const meta = (m >= 0xe1 && m <= 0xef && m !== 0xee) || m === 0xfe;
    if (!meta) out.push(b.subarray(i, end));
    i = end;
  }
  const total = out.reduce((n, x) => n + x.length, 0);
  const res = new Uint8Array(total);
  let at = 0;
  for (const x of out) { res.set(x, at); at += x.length; }
  return res;
}

pairsRoutes.post('/groups/:id/thanks', requireAuth, async (c) => {
  // Тело с фото в base64 — до ~410 КБ; явно большее отсекаем до разбора JSON (Hono кеширует текст тела, body() прочтёт его же).
  if (Number(c.req.header('content-length') ?? 0) > 700_000 || (await c.req.text()).length > 700_000) {
    throw new HttpError(413, 'validation', 'Фото слишком большое: не больше 300 КБ');
  }
  const input = await body(c, ThanksInput);
  const { db } = c.get('deps');
  const me = c.get('user').id;
  const { group: loaded } = await loadMember(db, c.req.param('id'), me);
  const group = await revealIfDue(db, loaded, c.get('deps').now());
  if (group.status !== 'revealed') throw new HttpError(409, 'not_revealed', 'Благодарность можно отправить после раскрытия');
  const a = await asReceiver(db, group.id, me);
  if (!a) throw notFound();
  // photo не передано — фото не трогаем; null — убираем; строка — заменяем.
  const photo = input.photo === undefined ? undefined : input.photo === null ? null : decodeThanksPhoto(input.photo);
  const set = photo === undefined ? { text: input.text } : { text: input.text, photo };
  await db.insert(thanks).values({ assignmentId: a.id, ...set }).onConflictDoUpdate({ target: thanks.assignmentId, set });
  return c.body(null, 204);
});

// Фото благодарности: только участникам группы и только после раскрытия. Чужая/несуществующая группа и чужой id — одинаковый 404.
pairsRoutes.get('/groups/:id/thanks/:thanksId/photo', requireAuth, async (c) => {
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

// ---------- напомнить ----------
pairsRoutes.post('/groups/:id/remind', requireAuth, async (c) => {
  const { db, now } = c.get('deps');
  const { group } = await loadOrganizer(db, c.req.param('id'), c.get('user').id);
  if (group.status !== 'drawn') throw conflict('Напоминание доступно после жеребьёвки');
  await rateLimit(db, `remind:${group.id}`, 1, 600, now());
  const members = await db
    .select({ userId: memberships.userId })
    .from(memberships)
    .where(and(eq(memberships.groupId, group.id), eq(memberships.ghost, false)));
  await db.transaction(async (tx: any) => {
    await onReminder(tx, group, members.map((m) => m.userId), 'manual', String(now().getTime()));
  });
  return c.body(null, 204);
});

// ---------- идеи подарка ----------
/** Вишлист для модели: имена участников группы в свободном тексте маскируются, как в чате (UI обещает, что имена в помощника не уходят). */
async function wishlistForAi(db: DBorTx, groupId: string, userId: string) {
  const wl = await loadWishlist(db, groupId, userId);
  const names = await groupNames(db, groupId);
  const r = (s: string) => (s ? redactIdentity(s, names).text : s);
  return { ...wl, items: wl.items.map((i) => ({ ...i, title: r(i.title), comment: i.comment ? r(i.comment) : i.comment })), dontGift: r(wl.dontGift), sizes: r(wl.sizes) };
}

pairsRoutes.post('/groups/:id/recipient/ideas', requireAuth, async (c) => {
  const deps = c.get('deps');
  const me = c.get('user').id;
  const { group } = await loadMember(deps.db, c.req.param('id'), me);
  const a = await asGiver(deps.db, group.id, me);
  if (!a) throw notFound('Жеребьёвка ещё не проведена');
  const wl = await wishlistForAi(deps.db, group.id, a.receiverId);
  // В модель — только вишлист и бюджет, без имён (инвариант приватности).
  return c.json(await giftIdeas(deps, me, { wishlist: wl, budget: group.budget, currency: 'KZT', lang: asLang(c.get('user').lang) }));
});

/** Перевод ИИ-подборки на язык Санты (вторым запросом — см. ai/ideas.ts). 409 — переводить нечего. */
pairsRoutes.post('/groups/:id/recipient/ideas/translate', requireAuth, async (c) => {
  const deps = c.get('deps');
  const me = c.get('user').id;
  const lang = asLang(c.get('user').lang);
  const { group } = await loadMember(deps.db, c.req.param('id'), me);
  const a = await asGiver(deps.db, group.id, me);
  if (!a) throw notFound('Жеребьёвка ещё не проведена');
  if (lang === 'ru') throw conflict('Перевод не нужен');
  const wl = await wishlistForAi(deps.db, group.id, a.receiverId);
  const r = await translateIdeas(deps, me, { wishlist: wl, budget: group.budget, currency: 'KZT', lang });
  if (!r) throw conflict('Не получилось перевести идеи');
  return c.json(r);
});

// ---------- идеи по ответам опросника ----------
pairsRoutes.get('/groups/:id/recipient/suggestions', requireAuth, async (c) => {
  const deps = c.get('deps');
  const me = c.get('user').id;
  const { group } = await loadMember(deps.db, c.req.param('id'), me);
  const a = await asGiver(deps.db, group.id, me);
  if (!a) throw notFound('Жеребьёвка ещё не проведена');
  const wl = await loadWishlist(deps.db, group.id, a.receiverId);
  // Только ответы и «что не дарить» получателя и бюджет группы — без имён.
  const out: SuggestResult = await suggestForRequest(deps.db, {
    interests: Object.keys(wl.interestDetails),
    interestDetails: wl.interestDetails,
    budget: group.budget,
    dontGift: wl.dontGift,
    kind: 'any',
    limit: 12,
  });
  return c.json(out);
});

export { forbidden };
