// Пара глазами участника: кому я дарю, отметки «купил/получил», общий прогресс и напоминание.
// Чат, раскрытие, благодарности и идеи подарка — в соседних файлах (chat.ts, revealRoutes.ts, thanks.ts, giftIdeas.ts).
// Инварианты анонимности — PLAN.md, раздел «Инварианты».
import { Hono } from 'hono';
import { and, eq, sql } from 'drizzle-orm';
import { FlagInput, type Recipient, type SantaInfo, type Progress } from '../../shared/api.js';
import { memberships, users } from '../db/schema.js';
import { body, requireAuth, loadOrganizer, conflict, rateLimit, type AppEnv } from '../http.js';
import { loadWishlist } from '../routes/wishlist.js';
import { revealIfDue } from './reveal.js';
import { maskedWishlist } from './giftIdeas.js';
import { onReminder } from '../notify/events.js';
import { botReceives, botSantaBuys } from './bots.js';
import { giverPair, receiverPair, userCard } from './context.js';

export const pairsRoutes = new Hono<AppEnv>();

pairsRoutes.get('/groups/:id/recipient', requireAuth, async (c) => {
  const { db, now } = c.get('deps');
  const { group: loaded, pair } = await giverPair(db, c.req.param('id'), c.get('user').id);
  const group = await revealIfDue(db, loaded, now());
  const card = await userCard(db, pair.receiverId);
  // ADR-44: до раскрытия Санта не знает, кому дарит — ни имени, ни аватара, ни userId; имена в тексте вишлиста маскируем
  const out: Recipient =
    group.status === 'revealed'
      ? { ...card, hidden: false, wishlist: await loadWishlist(db, group.id, pair.receiverId) }
      : { name: '', avatar: 'gift', gone: card.gone, hidden: true, wishlist: await maskedWishlist(db, group.id, pair.receiverId) };
  return c.json(out);
});

pairsRoutes.post('/groups/:id/bought', requireAuth, async (c) => {
  const { value } = await body(c, FlagInput);
  const { db } = c.get('deps');
  const me = c.get('user').id;
  const { group } = await giverPair(db, c.req.param('id'), me);
  await db.transaction(async (tx) => {
    await tx.update(memberships).set({ bought: value }).where(and(eq(memberships.groupId, group.id), eq(memberships.userId, me)));
    await botReceives(tx, group.id, me, value); // получатель-бот сразу «получает» подарок, иначе демо застрянет
  });
  return c.body(null, 204);
});

pairsRoutes.post('/groups/:id/received', requireAuth, async (c) => {
  const { value } = await body(c, FlagInput);
  const { db } = c.get('deps');
  const me = c.get('user').id;
  const { group } = await receiverPair(db, c.req.param('id'), me);
  await db.update(memberships).set({ received: value }).where(and(eq(memberships.groupId, group.id), eq(memberships.userId, me)));
  return c.body(null, 204);
});

pairsRoutes.get('/groups/:id/santa', requireAuth, async (c) => {
  const { db } = c.get('deps');
  const me = c.get('user').id;
  const { group, pair } = await receiverPair(db, c.req.param('id'), me);
  const [santa] = await db
    .select({ bought: memberships.bought })
    .from(memberships)
    .where(and(eq(memberships.groupId, group.id), eq(memberships.userId, pair.giverId)));
  // santaGone всегда false: признак «мой Санта удалился» + видимый в списке удалённый участник = личность Санты.
  // santaBought тоже не зависит от ghost: удаление аккаунта не сбрасывает bought, и ответ до и после удаления Санты одинаковый
  // (иначе true → false в момент появления «Удалённого участника» выдал бы, кто Санта).
  const out: SantaInfo = { santaBought: !!santa?.bought, santaGone: false };
  // Санта-бот «купит» подарок после первого запроса ОРГАНИЗАТОРА (демо). У остальных получателей флаг от запросов не зависит:
  // иначе перескок false → true выдал бы, что их Санта — бот.
  if (group.organizerId === me) await botSantaBuys(db, pair);
  return c.json(out);
});

// Только агрегаты: поштучные «кто не купил» + «кто не получил» выдают пары (инвариант №4).
pairsRoutes.get('/groups/:id/progress', requireAuth, async (c) => {
  const { db } = c.get('deps');
  const { group } = await loadOrganizer(db, c.req.param('id'), c.get('user').id);
  // Призраки (удалённые аккаунты) тоже не считаются: они уже не отметят «куплено/получено», и счётчик застрял бы на N−1 из N.
  // Боты не считаются: их «куплено/получено» выставляются автоматически и выдали бы, что бот — чей-то Санта (или получатель).
  const [counts] = await db
    .select({
      total: sql<number>`count(*)::int`,
      bought: sql<number>`count(*) filter (where ${memberships.bought})::int`,
      received: sql<number>`count(*) filter (where ${memberships.received})::int`,
    })
    .from(memberships)
    .innerJoin(users, eq(users.id, memberships.userId))
    .where(and(eq(memberships.groupId, group.id), eq(users.isBot, false), eq(memberships.ghost, false)));
  const out: Progress = { total: Number(counts.total), bought: Number(counts.bought), received: Number(counts.received) };
  return c.json(out);
});

pairsRoutes.post('/groups/:id/remind', requireAuth, async (c) => {
  const { db, now } = c.get('deps');
  const { group } = await loadOrganizer(db, c.req.param('id'), c.get('user').id);
  if (group.status !== 'drawn') throw conflict('Напоминание доступно после жеребьёвки');
  await rateLimit(db, `remind:${group.id}`, 1, 600, now());
  const members = await db
    .select({ userId: memberships.userId })
    .from(memberships)
    .where(and(eq(memberships.groupId, group.id), eq(memberships.ghost, false)));
  await db.transaction(async (tx) => {
    await onReminder(tx, group, members.map((m) => m.userId), 'manual', String(now().getTime()));
  });
  return c.body(null, 204);
});
