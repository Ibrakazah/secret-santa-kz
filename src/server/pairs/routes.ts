// Всё, что касается пар. Инварианты анонимности — PLAN.md, раздел «Инварианты».
import { Hono } from 'hono';
import { and, eq, gt, sql, asc } from 'drizzle-orm';
import {
  FlagInput, ChatSide, SendMessageInput, RevealOpenInput, ThanksInput,
  type Recipient, type SantaInfo, type Progress, type Message, type ChatPage, type RevealResult,
} from '../../shared/api.js';
import { assignments, memberships, users, messages, groups, thanks } from '../db/schema.js';
import {
  body, requireAuth, loadMember, loadOrganizer, notFound, conflict, forbidden, HttpError,
  rateLimit, todayIn, type AppEnv,
} from '../http.js';
import { loadWishlist } from '../routes/wishlist.js';
import { onMessage, onReminder } from '../notify/events.js';
import { asGiver, asReceiver } from './store.js';
import { giftIdeas } from '../ai/ideas.js';
import { botReceives, botReplyOnce, botSantaBuys } from './bots.js';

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
    .select({ bought: memberships.bought, ghost: memberships.ghost })
    .from(memberships)
    .where(and(eq(memberships.groupId, group.id), eq(memberships.userId, a.giverId)));
  // santaGone всегда false: признак «мой Санта удалился» + видимый в списке удалённый участник = личность Санты.
  const out: SantaInfo = { santaBought: !!m?.bought && !m?.ghost, santaGone: false };
  await botSantaBuys(db, a); // Санта-бот «купит» подарок после этого первого запроса
  return c.json(out);
});

// Только агрегаты: поштучные «кто не купил» + «кто не получил» выдают пары (инвариант №4).
pairsRoutes.get('/groups/:id/progress', requireAuth, async (c) => {
  const { db } = c.get('deps');
  const { group } = await loadOrganizer(db, c.req.param('id'), c.get('user').id);
  // Боты не считаются: их «куплено/получено» выставляются автоматически и выдали бы, что бот — чей-то Санта (или получатель).
  const [r] = await db
    .select({
      total: sql<number>`count(*)::int`,
      bought: sql<number>`count(*) filter (where ${memberships.bought})::int`,
      received: sql<number>`count(*) filter (where ${memberships.received})::int`,
    })
    .from(memberships)
    .innerJoin(users, eq(users.id, memberships.userId))
    .where(and(eq(memberships.groupId, group.id), eq(users.isBot, false)));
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
const toMessage = (m: typeof messages.$inferSelect, iAmGiver: boolean): Message => ({
  seq: m.seq,
  mine: m.fromGiver === iAmGiver,
  text: m.body,
  at: m.createdAt.toISOString(),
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
  if (!iAmGiver) await botSantaBuys(db, a);
  const out: ChatPage = { messages: rows.map((m: typeof messages.$inferSelect) => toMessage(m, iAmGiver)), unread: Number(u.n), unreadOther };
  return c.json(out);
});

pairsRoutes.post('/groups/:id/chat/:side', requireAuth, async (c) => {
  const { text } = await body(c, SendMessageInput);
  const { group, a, iAmGiver, db, me } = await thread(c);
  const { now } = c.get('deps');
  await rateLimit(db, `chat:${me}`, 20, 60, now());
  const receiverName = (await userCard(db, a.receiverId)).name;
  const msg = await db.transaction(async (tx: any) => {
    await tx.select({ id: assignments.id }).from(assignments).where(eq(assignments.id, a.id)).for('update');
    const [{ next }] = await tx
      .select({ next: sql<number>`coalesce(max(${messages.seq}), 0) + 1` })
      .from(messages)
      .where(eq(messages.assignmentId, a.id));
    const [row] = await tx
      .insert(messages)
      .values({ assignmentId: a.id, seq: Number(next), fromGiver: iAmGiver, body: text })
      .returning();
    await tx
      .update(assignments)
      .set(iAmGiver ? { giverLastReadSeq: Number(next) } : { receiverLastReadSeq: Number(next) })
      .where(eq(assignments.id, a.id));
    await onMessage(tx, group, a, iAmGiver, receiverName, now());
    if (iAmGiver) await botReplyOnce(tx, group, a, now()); // получатель-бот отвечает один раз
    return row;
  });
  return c.json(toMessage(msg, iAmGiver), 201);
});

// ---------- раскрытие ----------
pairsRoutes.post('/groups/:id/reveal/consent', requireAuth, async (c) => {
  const { value } = await body(c, FlagInput);
  const { db } = c.get('deps');
  const me = c.get('user').id;
  const { group } = await loadMember(db, c.req.param('id'), me);
  if (group.status === 'revealed') throw conflict('Раскрытие уже открыто — решение изменить нельзя');
  await db.update(memberships).set({ revealConsent: value }).where(and(eq(memberships.groupId, group.id), eq(memberships.userId, me)));
  return c.body(null, 204);
});

pairsRoutes.post('/groups/:id/reveal/open', requireAuth, async (c) => {
  const { confirmEarly } = await body(c, RevealOpenInput);
  const { db, now } = c.get('deps');
  const { group } = await loadOrganizer(db, c.req.param('id'), c.get('user').id);
  if (group.status === 'open') throw conflict('Сначала проведите жеребьёвку');
  if (group.status === 'revealed') return c.body(null, 204);
  if (todayIn(group.tz, now()) < group.exchangeDate && !confirmEarly) {
    throw conflict('Дата вручения ещё не наступила. Открыть раскрытие раньше?', 'conflict');
  }
  await db.update(groups).set({ status: 'revealed', revealedAt: now() }).where(eq(groups.id, group.id));
  return c.body(null, 204);
});

pairsRoutes.get('/groups/:id/reveal', requireAuth, async (c) => {
  const { db } = c.get('deps');
  const { group } = await loadMember(db, c.req.param('id'), c.get('user').id);
  if (group.status !== 'revealed') throw new HttpError(409, 'not_revealed', 'Раскрытие ещё не открыто');
  const rows = await db
    .select({ a: assignments, consent: memberships.revealConsent })
    .from(assignments)
    .innerJoin(memberships, and(eq(memberships.groupId, assignments.groupId), eq(memberships.userId, assignments.giverId)))
    .where(eq(assignments.groupId, group.id));
  // Полный список — только если согласились все. Иначе по дополнению (кто не дарит / кому не дарят)
  // вычислялась бы пара несогласившегося. Тогда каждый видит лишь свои пары: своего Санту (если он согласен) и кому дарил сам.
  const meId = c.get('user').id;
  const everyone = rows.every((r) => r.consent);
  const visible = everyone ? rows : rows.filter((r) => r.a.giverId === meId || (r.consent && r.a.receiverId === meId));
  const pairs: RevealResult['pairs'] = [];
  for (const { a } of visible) {
    const [t] = await db.select({ text: thanks.text }).from(thanks).where(eq(thanks.assignmentId, a.id));
    const giver = await userCard(db, a.giverId);
    const receiver = await userCard(db, a.receiverId);
    pairs.push({
      giver: { name: giver.name, avatar: giver.avatar as any },
      receiver: { name: receiver.name, avatar: receiver.avatar as any },
      thanks: t?.text ?? null,
      toMe: a.receiverId === c.get('user').id,
    });
  }
  pairs.sort((x, y) => x.giver.name.localeCompare(y.giver.name, 'ru'));
  const out: RevealResult = { pairs, someHidden: !everyone };
  return c.json(out);
});

pairsRoutes.post('/groups/:id/thanks', requireAuth, async (c) => {
  const { text } = await body(c, ThanksInput);
  const { db } = c.get('deps');
  const me = c.get('user').id;
  const { group } = await loadMember(db, c.req.param('id'), me);
  if (group.status !== 'revealed') throw new HttpError(409, 'not_revealed', 'Благодарность можно отправить после раскрытия');
  const a = await asReceiver(db, group.id, me);
  if (!a) throw notFound();
  await db.insert(thanks).values({ assignmentId: a.id, text }).onConflictDoUpdate({ target: thanks.assignmentId, set: { text } });
  return c.body(null, 204);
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
pairsRoutes.post('/groups/:id/recipient/ideas', requireAuth, async (c) => {
  const deps = c.get('deps');
  const me = c.get('user').id;
  const { group } = await loadMember(deps.db, c.req.param('id'), me);
  const a = await asGiver(deps.db, group.id, me);
  if (!a) throw notFound('Жеребьёвка ещё не проведена');
  const wl = await loadWishlist(deps.db, group.id, a.receiverId);
  // В модель — только вишлист и бюджет, без имён (инвариант приватности).
  return c.json(await giftIdeas(deps, me, { wishlist: wl, budget: group.budget, currency: 'KZT' }));
});

export { forbidden };
