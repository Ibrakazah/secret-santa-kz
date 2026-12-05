// «Угадай Санту» (ADR-43). До раскрытия каждый тайно выбирает, кто, по его мнению, его Санта.
// АНОНИМНОСТЬ:
//  - догадку видит только её автор; другим — только агрегат «сколько человек уже гадают»;
//  - сервер ничего не отвечает о правильности до раскрытия: ответ PUT одинаков для верной и неверной догадки;
//  - выбирать можно любого живого участника, кроме себя, — в том числе того, кому дарю сам (в цикле из двух это и есть мой Санта),
//    поэтому список вариантов не зависит от пар.
import { Hono } from 'hono';
import { and, eq, inArray } from 'drizzle-orm';
import { GuessInput, type GuessState, type GuessBoard } from '../../shared/api.js';
import type { DBorTx } from '../db/index.js';
import { assignments, memberships, santaGuesses, users } from '../db/schema.js';
import { body, conflict, HttpError, loadMember, rateLimit, requireAuth, type AppEnv, type GroupRow } from '../http.js';
import { revealIfDue } from './reveal.js';

export const guessRoutes = new Hono<AppEnv>();

/** Живые участники группы (без удалённых). Назвать можно любого, включая бота пробной группы; гадают только люди. */
async function people(db: DBorTx, groupId: string) {
  return db
    .select({ id: users.id, name: users.name, avatar: users.avatar, bot: users.isBot })
    .from(memberships)
    .innerJoin(users, eq(users.id, memberships.userId))
    .where(and(eq(memberships.groupId, groupId), eq(memberships.ghost, false)));
}

async function state(db: DBorTx, group: GroupRow, me: string): Promise<GuessState> {
  const ppl = await people(db, group.id);
  const [mine] = await db.select({ guessId: santaGuesses.guessId }).from(santaGuesses).where(and(eq(santaGuesses.groupId, group.id), eq(santaGuesses.userId, me)));
  const live = new Set(ppl.map((p) => p.id));
  const humans = ppl.filter((p) => !p.bot).map((p) => p.id);
  // «уже гадают» — только живые люди, чья догадка указывает на живого участника (ушедший из группы не в счёт)
  const rows = humans.length
    ? await db.select({ guessId: santaGuesses.guessId }).from(santaGuesses).where(and(eq(santaGuesses.groupId, group.id), inArray(santaGuesses.userId, humans)))
    : [];
  const n = rows.filter((r) => live.has(r.guessId)).length;
  return {
    open: group.status === 'drawn',
    mine: mine && live.has(mine.guessId) ? mine.guessId : null,
    options: ppl
      .filter((p) => p.id !== me)
      .map((p) => ({ userId: p.id, name: p.name, avatar: p.avatar as GuessState['options'][number]['avatar'] }))
      .sort((a, b) => a.name.localeCompare(b.name, 'ru')),
    guessed: Number(n),
    total: humans.length,
  };
}

guessRoutes.get('/groups/:id/guess', requireAuth, async (c) => {
  const { db, now } = c.get('deps');
  const me = c.get('user').id;
  const { group: loaded } = await loadMember(db, c.req.param('id'), me);
  const group = await revealIfDue(db, loaded, now());
  return c.json(await state(db, group, me));
});

guessRoutes.put('/groups/:id/guess', requireAuth, async (c) => {
  const { db, now } = c.get('deps');
  const me = c.get('user').id;
  const { userId } = await body(c, GuessInput);
  const { group: loaded } = await loadMember(db, c.req.param('id'), me);
  const group = await revealIfDue(db, loaded, now());
  if (group.status === 'open') throw conflict('Гадать можно после жеребьёвки', 'conflict');
  if (group.status === 'revealed') throw conflict('Пары уже раскрыты — догадку не изменить', 'conflict');
  await rateLimit(db, `guess:${me}:${group.id}`, 60, 3600, now());
  if (userId === null) {
    await db.delete(santaGuesses).where(and(eq(santaGuesses.groupId, group.id), eq(santaGuesses.userId, me)));
  } else {
    if (userId === me) throw new HttpError(400, 'validation', 'Себе Санта не дарит — выберите другого');
    const ok = (await people(db, group.id)).some((p) => p.id === userId);
    if (!ok) throw new HttpError(400, 'validation', 'Такого участника в группе нет');
    await db
      .insert(santaGuesses)
      .values({ groupId: group.id, userId: me, guessId: userId, updatedAt: now() })
      .onConflictDoUpdate({ target: [santaGuesses.groupId, santaGuesses.userId], set: { guessId: userId, updatedAt: now() } });
  }
  return c.json(await state(db, group, me));
});

/**
 * Итог игры — только после раскрытия (вызывается из GET /reveal и экрана вечеринки).
 * Для каждого получателя: кого он назвал и угадал ли; плюс счёт «сыщиков».
 */
export async function guessBoard(db: DBorTx, groupId: string): Promise<GuessBoard> {
  const rows = await db
    .select({ userId: santaGuesses.userId, guessId: santaGuesses.guessId, giverId: assignments.giverId })
    .from(santaGuesses)
    .innerJoin(assignments, and(eq(assignments.groupId, santaGuesses.groupId), eq(assignments.receiverId, santaGuesses.userId)))
    .where(eq(santaGuesses.groupId, groupId));
  const byReceiver = new Map(rows.map((r) => [r.userId, { guessId: r.guessId, right: r.guessId === r.giverId }]));
  return { byReceiver, guessed: rows.length, right: rows.filter((r) => r.guessId === r.giverId).length };
}
