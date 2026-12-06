// Анонимный чат пары: у каждого участника два треда — со своим получателем и со своим Сантой.
import { Hono } from 'hono';
import { and, eq, gt, sql, asc } from 'drizzle-orm';
import { ChatSide, SendMessageInput, type Message, type ChatPage, type ChatPreview } from '../../shared/api.js';
import { redactIdentity } from '../../shared/redact.js';
import { assignments, messages } from '../db/schema.js';
import type { DBorTx } from '../db/index.js';
import { body, requireAuth, loadMember, notFound, rateLimit, type AppEnv, type C } from '../http.js';
import { onMessage } from '../notify/events.js';
import { asGiver, asReceiver } from './store.js';
import { botReply, botSantaBuys } from './bots.js';
import { groupNames } from './redact.js';
import { giverPair, receiverPair, userCard } from './context.js';

export const chatRoutes = new Hono<AppEnv>();

type MessageRow = typeof messages.$inferSelect;

/** Тред по :side — `recipient` (я Санта) или `santa` (я получатель). Неизвестная сторона — 404, как несуществующий адрес. */
async function thread(c: C) {
  const side = ChatSide.safeParse(c.req.param('side'));
  if (!side.success) throw notFound();
  const { db } = c.get('deps');
  const me = c.get('user').id;
  const iAmGiver = side.data === 'recipient';
  const groupId = c.req.param('id') ?? '';
  const { group, pair } = iAmGiver ? await giverPair(db, groupId, me) : await receiverPair(db, groupId, me);
  return { group, pair, iAmGiver, db, me };
}

/** Сколько в треде сообщений от собеседника после lastRead. */
async function unreadCount(db: DBorTx, assignmentId: string, lastRead: number, iAmGiver: boolean) {
  const [row] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(messages)
    .where(and(eq(messages.assignmentId, assignmentId), gt(messages.seq, lastRead), eq(messages.fromGiver, !iAmGiver)));
  return Number(row.n);
}

// Строго 4 поля — ни автора, ни id треда (инвариант №3).
// masked/hidden — только если что-то скрыто. Текст в базе уже очищен при отправке; на чтении чистим ещё раз
// (старые сообщения до появления скрытия, переименование участника) — это идемпотентно: «▒▒▒» не содержит букв.
const toMessage = (m: MessageRow, iAmGiver: boolean, names: string[]): Message => {
  const redacted = redactIdentity(m.body, names);
  const hidden = m.masked + redacted.count;
  return {
    seq: m.seq,
    mine: m.fromGiver === iAmGiver,
    text: redacted.text,
    at: m.createdAt.toISOString(),
    ...(hidden > 0 ? { masked: true as const, hidden } : {}),
  };
};

// Предпросмотр скрытия до отправки: ничего не сохраняется. Нужен любому участнику, у которого есть пара (как и сам чат).
// Регистрируется раньше `/chat/:side`, иначе «preview» поймался бы как сторона.
chatRoutes.post('/groups/:id/chat/preview', requireAuth, async (c) => {
  const { text } = await body(c, SendMessageInput);
  const { db, now } = c.get('deps');
  const me = c.get('user').id;
  const { group } = await loadMember(db, c.req.param('id'), me);
  await rateLimit(db, `chatprev:${me}`, 120, 60, now());
  const redacted = redactIdentity(text, await groupNames(db, group.id));
  const out: ChatPreview = { text: redacted.text, masked: redacted.masked, hidden: redacted.count };
  return c.json(out);
});

chatRoutes.get('/groups/:id/chat/:side', requireAuth, async (c) => {
  const { group, pair, iAmGiver, db, me } = await thread(c);
  const after = Math.max(0, Number(c.req.query('after') ?? 0) || 0);
  const rows = await db
    .select()
    .from(messages)
    .where(and(eq(messages.assignmentId, pair.id), gt(messages.seq, after)))
    .orderBy(asc(messages.seq))
    .limit(200);
  const maxSeq = rows.length ? rows[rows.length - 1].seq : 0;
  // помечаем прочитанным только когда тред реально открыт (фоновый опрос бейджей не должен «читать» за человека)
  if (maxSeq && c.req.query('read') === '1') {
    await db
      .update(assignments)
      .set(iAmGiver ? { giverLastReadSeq: sql`greatest(${assignments.giverLastReadSeq}, ${maxSeq})` } : { receiverLastReadSeq: sql`greatest(${assignments.receiverLastReadSeq}, ${maxSeq})` })
      .where(eq(assignments.id, pair.id));
  }
  // непрочитанное во втором моём треде — для бейджа на соседней вкладке; там я в обратной роли
  const otherPair = iAmGiver ? await asReceiver(db, group.id, me) : await asGiver(db, group.id, me);
  const unreadOther = otherPair
    ? await unreadCount(db, otherPair.id, iAmGiver ? otherPair.receiverLastReadSeq : otherPair.giverLastReadSeq, !iAmGiver)
    : 0;
  // отметка прочтения могла только что сдвинуться — перечитываем её из базы
  const [fresh] = await db.select().from(assignments).where(eq(assignments.id, pair.id));
  const unread = await unreadCount(db, pair.id, iAmGiver ? fresh.giverLastReadSeq : fresh.receiverLastReadSeq, iAmGiver);
  if (!iAmGiver && group.organizerId === me) await botSantaBuys(db, pair);
  const names = await groupNames(db, group.id);
  const out: ChatPage = { messages: rows.map((m) => toMessage(m, iAmGiver, names)), unread, unreadOther };
  return c.json(out);
});

chatRoutes.post('/groups/:id/chat/:side', requireAuth, async (c) => {
  const { text } = await body(c, SendMessageInput);
  const { group, pair, iAmGiver, db, me } = await thread(c);
  const { now } = c.get('deps');
  await rateLimit(db, `chat:${me}`, 20, 60, now());
  const receiverName = (await userCard(db, pair.receiverId)).name;
  // Имена, телефоны, @ники и ссылки скрываются ДО записи: оригинал нигде не хранится, а уведомления текст сообщения не содержат вовсе.
  const names = await groupNames(db, group.id);
  const clean = redactIdentity(text, names);
  const saved = await db.transaction(async (tx) => {
    // блокировка пары сериализует отправку: два сообщения не получат один seq
    await tx.select({ id: assignments.id }).from(assignments).where(eq(assignments.id, pair.id)).for('update');
    const [{ next }] = await tx
      .select({ next: sql<number>`coalesce(max(${messages.seq}), 0) + 1` })
      .from(messages)
      .where(eq(messages.assignmentId, pair.id));
    const seq = Number(next);
    const [row] = await tx
      .insert(messages)
      .values({ assignmentId: pair.id, seq, fromGiver: iAmGiver, body: clean.text, masked: clean.count })
      .returning();
    await tx
      .update(assignments)
      .set(iAmGiver ? { giverLastReadSeq: seq } : { receiverLastReadSeq: seq })
      .where(eq(assignments.id, pair.id));
    await onMessage(tx, group, pair, iAmGiver, receiverName, now());
    if (iAmGiver) await botReply(tx, group, pair, now(), clean.text); // получатель-бот отвечает по смыслу, до 6 раз
    return row;
  });
  return c.json(toMessage(saved, iAmGiver, names), 201);
});
