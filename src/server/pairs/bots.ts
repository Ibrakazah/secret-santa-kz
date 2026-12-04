// Поведение ботов после жеребьёвки. Тексты — детерминированные заготовки, без ИИ.
// Боты нужны, чтобы организатор мог пройти все экраны один. АНОНИМНОСТЬ: бот действует только в парах самого организатора
// (бот — его получатель; бот-Санта сам не пишет). Пары «бот ↔ кто-то ещё» остаются немыми: иначе по активности было бы видно, кто чей Санта.
// Модуль читает assignments, поэтому живёт в pairs/ (инвариант кода в tests/features.test.ts).
import { and, eq, sql } from 'drizzle-orm';
import type { DBorTx } from '../db/index.js';
import { assignments, memberships, messages, users } from '../db/schema.js';
import { onMessage } from '../notify/events.js';
import { redactForGroup } from './redact.js';

const REPLIES = [
  'Ой, как приятно получить сообщение от Санты! Спасибо, что стараешься — я люблю сюрпризы, жду с нетерпением 🎁',
  'Привет, Санта! Рад(а) общению. Из пожеланий — всё, что есть в моём вишлисте, остальное доверяю твоему вкусу 😊',
  'Спасибо за сообщение! Не переживай насчёт выбора — любой подарок от души мне понравится ❄️',
];

/** Один и тот же бот всегда выбирает одну и ту же заготовку (детерминированно, без rng). */
const pick = <T,>(list: T[], key: string): T => {
  let h = 0;
  for (const ch of key) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return list[h % list.length];
};

/**
 * Сразу после жеребьёвки (в той же транзакции): боты «согласны на раскрытие». Приветствий боты НЕ шлют:
 * иначе организатор-игрок по наличию/отсутствию первого сообщения от «своего Санты» отличал бы бота от человека
 * и в малой группе вычислял, кто его Санта. Диалог начинает организатор сам.
 */
export async function botsOnDrawn(tx: DBorTx, g: { id: string; name: string; organizerId: string }, _now: Date) {
  await tx
    .update(memberships)
    .set({ revealConsent: true })
    .where(and(eq(memberships.groupId, g.id), sql`${memberships.userId} in (select id from ${users} where ${users.isBot})`));
}

/** Организатор написал своему получателю-боту: бот отвечает один раз, на первое сообщение. */
export async function botReplyOnce(tx: DBorTx, g: { id: string; name: string }, a: { id: string; giverId: string; receiverId: string }, now: Date) {
  const [bot] = await tx.select({ id: users.id, name: users.name }).from(users).where(and(eq(users.id, a.receiverId), eq(users.isBot, true)));
  if (!bot) return;
  const [r] = await tx
    .select({ replied: sql<number>`count(*) filter (where not ${messages.fromGiver})::int`, last: sql<number>`coalesce(max(${messages.seq}), 0)::int` })
    .from(messages)
    .where(eq(messages.assignmentId, a.id));
  if (Number(r.replied) > 0) return;
  const seq = Number(r.last) + 1;
  // заготовка тоже идёт через скрытие имён: правило «в чате нет имён» не имеет исключений для ботов
  const clean = await redactForGroup(tx, g.id, pick(REPLIES, bot.id));
  await tx.insert(messages).values({ assignmentId: a.id, seq, fromGiver: false, body: clean.text, masked: clean.count });
  await tx.update(assignments).set({ receiverLastReadSeq: seq }).where(eq(assignments.id, a.id));
  await onMessage(tx, g, a, false, bot.name, now);
}

/** Организатор отметил «подарок куплен», а получатель — бот: бот «получает» подарок. */
export async function botReceives(tx: DBorTx, groupId: string, giverId: string, value: boolean) {
  const [a] = await tx.select().from(assignments).where(and(eq(assignments.groupId, groupId), eq(assignments.giverId, giverId)));
  if (!a) return;
  await tx
    .update(memberships)
    .set({ received: value })
    .where(and(eq(memberships.groupId, groupId), eq(memberships.userId, a.receiverId), sql`${memberships.userId} in (select id from ${users} where ${users.isBot})`));
}

/**
 * Первый же запрос организатора к экрану «мой Санта» (после этого ответа) помечает бота-Санту купившим.
 * Вызывается и из /santa, и из чтения треда с Сантой; повторные вызовы ничего не меняют.
 */
export async function botSantaBuys(tx: DBorTx, a: { groupId: string; giverId: string }) {
  await tx
    .update(memberships)
    .set({ bought: true })
    .where(and(eq(memberships.groupId, a.groupId), eq(memberships.userId, a.giverId), eq(memberships.bought, false), sql`${memberships.userId} in (select id from ${users} where ${users.isBot})`));
}
