import { and, eq } from 'drizzle-orm';
import type { DB, Tx } from '../db/index.js';
import { groups, memberships, exclusions, assignments, users, wishlistItems, santaGuesses } from '../db/schema.js';
import { or, inArray } from 'drizzle-orm';
import { draw, validatePairs, type DrawResult } from './algorithm.js';
import { onDrawn, onAutodrawFail, onDrawCancelled } from '../notify/events.js';
import { botsOnDrawn } from '../pairs/bots.js';
import { HttpError, conflict } from '../http.js';
import { effectiveRevealAt, REVEAL_GAP_MS } from '../../shared/time.js';

async function loadInput(tx: Tx | DB, groupId: string) {
  const members = await tx
    .select({ userId: memberships.userId, name: users.name })
    .from(memberships)
    .innerJoin(users, eq(users.id, memberships.userId))
    .where(and(eq(memberships.groupId, groupId), eq(memberships.ghost, false)));
  const ex = await tx.select().from(exclusions).where(eq(exclusions.groupId, groupId));
  const [g] = await tx.select({ organizerId: groups.organizerId }).from(groups).where(eq(groups.id, groupId));
  return {
    organizer: g?.organizerId,
    members,
    participants: members.map((m) => m.userId),
    exclusions: ex.map((e) => [e.userA, e.userB] as [string, string]),
  };
}

function named(result: DrawResult, members: { userId: string; name: string }[]) {
  if (result.ok) return [];
  const byId = new Map(members.map((m) => [m.userId, m.name]));
  return result.blockers.map((userId) => ({ userId, name: byId.get(userId) ?? '?' }));
}

/** Сухой прогон без записи. */
export async function checkDraw(db: DB, groupId: string, rng: () => number) {
  const input = await loadInput(db, groupId);
  const r = draw({ participants: input.participants, exclusions: input.exclusions, rng, organizer: input.organizer });
  if (r.ok) return r.warning ? { ok: true as const, warning: r.warning } : { ok: true as const };
  // too_constrained — отдельная причина: перебор пары найдёт, но они были бы почти предопределены (ADR в DECISIONS.md).
  return { ok: false as const, reason: r.reason, blockers: named(r, input.members) };
}

/**
 * Жеребьёвка в транзакции. Строка группы блокируется FOR UPDATE; участники читаются ПОСЛЕ блокировки,
 * а join/leave берут FOR SHARE — поэтому никто не останется без пары, и двойной запуск невозможен.
 */
export async function runDraw(db: DB, groupId: string, rng: () => number, now: Date) {
  return db.transaction(async (tx) => {
    const [g] = await tx.select().from(groups).where(eq(groups.id, groupId)).for('update');
    if (!g) throw new HttpError(404, 'not_found', 'Группа не найдена');
    if (g.status !== 'open') throw conflict('Жеребьёвка уже проведена', 'already_drawn');

    const input = await loadInput(tx, groupId);
    const r = draw({ participants: input.participants, exclusions: input.exclusions, rng, organizer: input.organizer });
    if (!r.ok) {
      if (r.reason === 'too_few') throw new HttpError(409, 'too_few_members', 'Для жеребьёвки нужно минимум 3 участника');
      if (r.reason === 'too_constrained') {
        // Тот же код, что у «невозможна»: клиент показывает, кому не хватает вариантов, и просит убрать исключения.
        throw new HttpError(409, 'draw_impossible', 'Исключений так много, что пары почти предопределены: уберите часть из них', { blockers: named(r, input.members) });
      }
      throw new HttpError(409, 'draw_impossible', 'С такими исключениями жеребьёвка невозможна', { blockers: named(r, input.members) });
    }
    const bad = validatePairs(input.participants, input.exclusions, r.pairs);
    if (bad) throw new Error(`draw produced invalid pairs: ${bad}`);

    await tx.insert(assignments).values(r.pairs.map((p) => ({ groupId, giverId: p.giver, receiverId: p.receiver })));
    // Пары не должны раскрыться «сразу после жеребьёвки»: если время раскрытия уже прошло
    // (поздняя жеребьёвка в день вручения, ленивый автозапуск), фиксируем его как «через час» — организатор видит это в «Управлении».
    const due = effectiveRevealAt({ ...g, drawnAt: now }).getTime();
    const pinned = due <= now.getTime() ? new Date(now.getTime() + REVEAL_GAP_MS) : undefined;
    await tx.update(groups).set({ status: 'drawn', drawnAt: now, autoDraw: false, ...(pinned ? { revealAt: pinned } : {}) }).where(eq(groups.id, groupId));
    await onDrawn(tx, g, input.participants);
    await botsOnDrawn(tx, g, now);
    return { warning: r.warning };
  });
}

/**
 * Отмена жеребьёвки (только до раскрытия): пары, чаты и благодарности удаляются, статусы «купил/получил/согласие» сбрасываются,
 * ушедшие участники (ghost) убираются из группы. Группа снова открыта: можно принять новых, поправить исключения и провести заново.
 * Нужна, когда кто-то ушёл после жеребьёвки и его получатель остался без Санты. Пар организатор при этом не узнаёт.
 */
export async function cancelDraw(db: DB, groupId: string) {
  return db.transaction(async (tx) => {
    const [g] = await tx.select().from(groups).where(eq(groups.id, groupId)).for('update');
    if (!g) throw new HttpError(404, 'not_found', 'Группа не найдена');
    if (g.status === 'open') throw conflict('Жеребьёвка ещё не проводилась', 'conflict');
    if (g.status === 'revealed') throw conflict('После раскрытия отменить жеребьёвку нельзя', 'conflict');

    await tx.delete(assignments).where(eq(assignments.groupId, groupId)); // сообщения и благодарности — каскадом
    await tx.delete(santaGuesses).where(eq(santaGuesses.groupId, groupId)); // новые пары — новая игра «Угадай Санту»
    const ghosts = (await tx.select({ id: memberships.userId }).from(memberships).where(and(eq(memberships.groupId, groupId), eq(memberships.ghost, true)))).map((m) => m.id);
    if (ghosts.length) {
      await tx.delete(wishlistItems).where(and(eq(wishlistItems.groupId, groupId), inArray(wishlistItems.userId, ghosts)));
      await tx.delete(exclusions).where(and(eq(exclusions.groupId, groupId), or(inArray(exclusions.userA, ghosts), inArray(exclusions.userB, ghosts))));
      await tx.delete(memberships).where(and(eq(memberships.groupId, groupId), inArray(memberships.userId, ghosts)));
    }
    await tx.update(memberships).set({ bought: false, received: false, revealConsent: false }).where(eq(memberships.groupId, groupId));
    await tx.update(groups).set({ status: 'open', drawnAt: null }).where(eq(groups.id, groupId));
    const left = await tx.select({ id: memberships.userId }).from(memberships).where(eq(memberships.groupId, groupId));
    await onDrawCancelled(tx, g, left.map((m) => m.id));
  });
}

/** Выключить автозапуск и сказать организатору — ровно один раз, даже если cron пришёл параллельно (условный UPDATE). */
async function autodrawFailOnce(db: DB, g: typeof groups.$inferSelect, reason: string) {
  await db.transaction(async (tx) => {
    const off = await tx
      .update(groups)
      .set({ autoDraw: false })
      .where(and(eq(groups.id, g.id), eq(groups.autoDraw, true)))
      .returning({ id: groups.id });
    if (off.length) await onAutodrawFail(tx, g, reason);
  });
}

/** Автожеребьёвка: группы с auto_draw, наступившей датой и ≥ 3 участниками. onlyGroup — ленивый запуск для одной группы. */
export async function runDueAutoDraws(db: DB, rng: () => number, now: Date, onlyGroup?: string) {
  const due = await db
    .select()
    .from(groups)
    .where(and(eq(groups.status, 'open'), eq(groups.autoDraw, true), onlyGroup ? eq(groups.id, onlyGroup) : undefined));
  const done: string[] = [];
  for (const g of due) {
    if (g.drawAt.getTime() > now.getTime()) continue;
    const input = await loadInput(db, g.id);
    if (input.participants.length < 3) {
      // дата пришла, а людей мало: один раз говорим организатору и выключаем автозапуск
      await autodrawFailOnce(db, g, 'Для жеребьёвки нужно минимум 3 участника');
      continue;
    }
    try {
      await runDraw(db, g.id, rng, now);
      done.push(g.id);
    } catch (e) {
      if (e instanceof HttpError && e.code === 'already_drawn') continue;
      // причина — русский текст ошибки, он же ключ серверного словаря (server/i18n.ts): получатель увидит её на своём языке
      const reason = e instanceof HttpError ? e.message : 'Внутренняя ошибка';
      await autodrawFailOnce(db, g, reason);
    }
  }
  return done;
}
