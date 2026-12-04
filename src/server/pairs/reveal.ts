// Единое раскрытие: все пары раскрываются разом — в revealAt группы (12:00 дня вручения по её поясу, если организатор не выбрал другое)
// или по кнопке «Раскрыть сейчас». Переход drawn → revealed делается ровно один раз (UPDATE … WHERE status = 'drawn' атомарен),
// в той же транзакции создаются уведомления. Запускается лениво (запросы к группе) и из cron.
import { and, eq } from 'drizzle-orm';
import type { DB } from '../db/index.js';
import { deliveryPrefs, groups, memberships } from '../db/schema.js';
import { onRevealed } from '../notify/events.js';
import { effectiveRevealAt, secondsUntil } from '../../shared/time.js';
import type { RevealStatus } from '../../shared/api.js';
import type { GroupRow } from '../http.js';

/** Раскрывает группу сейчас. true — это сделали мы (уведомления отправлены); false — уже раскрыта или жеребьёвки не было. */
export async function revealNow(db: DB, groupId: string, now: Date): Promise<boolean> {
  return db.transaction(async (tx) => {
    const rows = await tx
      .update(groups)
      .set({ status: 'revealed', revealedAt: now })
      .where(and(eq(groups.id, groupId), eq(groups.status, 'drawn')))
      .returning();
    if (!rows.length) return false;
    // Пункты выдачи больше не нужны: подарки вручены, пары открыты (ADR-38). Код посылки остаётся до «Забрал(а)»: подарок может ещё лежать в постамате, а код — не адрес.
    await tx.delete(deliveryPrefs).where(eq(deliveryPrefs.groupId, groupId));
    const members = await tx
      .select({ userId: memberships.userId })
      .from(memberships)
      .where(and(eq(memberships.groupId, groupId), eq(memberships.ghost, false)));
    await onRevealed(tx, rows[0], members.map((m) => m.userId));
    return true;
  });
}

export const revealDue = (g: GroupRow, now: Date) => g.status === 'drawn' && effectiveRevealAt(g).getTime() <= now.getTime();

/** Ленивая проверка: если пора — раскрываем и возвращаем свежую строку группы. */
export async function revealIfDue(db: DB, g: GroupRow, now: Date): Promise<GroupRow> {
  if (!revealDue(g, now)) return g;
  await revealNow(db, g.id, now);
  const [fresh] = await db.select().from(groups).where(eq(groups.id, g.id));
  return fresh ?? g;
}

/** Cron: раскрыть все группы, у которых пришло время. Возвращает число раскрытых. */
export async function runDueReveals(db: DB, now: Date): Promise<number> {
  const drawn = await db.select().from(groups).where(eq(groups.status, 'drawn'));
  let n = 0;
  for (const g of drawn) if (revealDue(g, now) && (await revealNow(db, g.id, now))) n++;
  return n;
}

/** Статус для таймера и анимации: ничего, кроме времени (пары не раскрываются никому до revealed). */
export function revealStatus(g: GroupRow, now: Date): RevealStatus {
  const at = effectiveRevealAt(g);
  return {
    revealed: g.status === 'revealed',
    revealAt: at.toISOString(),
    secondsLeft: g.status === 'revealed' ? 0 : secondsUntil(at, now),
    serverNow: now.toISOString(),
    revealedAt: g.revealedAt ? g.revealedAt.toISOString() : null,
    drawn: g.status !== 'open',
  };
}
