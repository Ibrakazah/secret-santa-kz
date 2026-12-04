import { and, eq } from 'drizzle-orm';
import type { DB, Tx } from '../db/index.js';
import { groups, memberships, exclusions, assignments, users } from '../db/schema.js';
import { draw, validatePairs, type DrawResult } from './algorithm.js';
import { onDrawn, onAutodrawFail } from '../notify/events.js';
import { HttpError, conflict } from '../http.js';

async function loadInput(tx: Tx | DB, groupId: string) {
  const members = await tx
    .select({ userId: memberships.userId, name: users.name })
    .from(memberships)
    .innerJoin(users, eq(users.id, memberships.userId))
    .where(and(eq(memberships.groupId, groupId), eq(memberships.ghost, false)));
  const ex = await tx.select().from(exclusions).where(eq(exclusions.groupId, groupId));
  return {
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
  const r = draw({ participants: input.participants, exclusions: input.exclusions, rng });
  if (r.ok) return r.warning ? { ok: true as const, warning: r.warning } : { ok: true as const };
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
    const r = draw({ participants: input.participants, exclusions: input.exclusions, rng });
    if (!r.ok) {
      if (r.reason === 'too_few') throw new HttpError(409, 'too_few_members', 'Для жеребьёвки нужно минимум 3 участника');
      throw new HttpError(409, 'draw_impossible', 'С такими исключениями жеребьёвка невозможна', { blockers: named(r, input.members) });
    }
    const bad = validatePairs(input.participants, input.exclusions, r.pairs);
    if (bad) throw new Error(`draw produced invalid pairs: ${bad}`);

    await tx.insert(assignments).values(r.pairs.map((p) => ({ groupId, giverId: p.giver, receiverId: p.receiver })));
    await tx.update(groups).set({ status: 'drawn', drawnAt: now, autoDraw: false }).where(eq(groups.id, groupId));
    await onDrawn(tx, g, input.participants);
    return { warning: r.warning };
  });
}

/** Автожеребьёвка: группы с auto_draw, наступившей датой и ≥ 3 участниками. */
export async function runDueAutoDraws(db: DB, rng: () => number, now: Date) {
  const due = await db.select().from(groups).where(and(eq(groups.status, 'open'), eq(groups.autoDraw, true)));
  const done: string[] = [];
  for (const g of due) {
    if (g.drawAt.getTime() > now.getTime()) continue;
    const input = await loadInput(db, g.id);
    if (input.participants.length < 3) {
      // дата пришла, а людей мало: один раз говорим организатору и выключаем автозапуск
      await db.transaction(async (tx) => {
        await tx.update(groups).set({ autoDraw: false }).where(eq(groups.id, g.id));
        await onAutodrawFail(tx, g, 'в группе меньше 3 участников.');
      });
      continue;
    }
    try {
      await runDraw(db, g.id, rng, now);
      done.push(g.id);
    } catch (e) {
      if (e instanceof HttpError && e.code === 'already_drawn') continue;
      const reason = e instanceof HttpError ? e.message + '.' : 'внутренняя ошибка.';
      await db.transaction(async (tx) => {
        await tx.update(groups).set({ autoDraw: false }).where(eq(groups.id, g.id));
        await onAutodrawFail(tx, g, reason);
      });
    }
  }
  return done;
}
