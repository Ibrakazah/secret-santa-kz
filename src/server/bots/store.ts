// Боты-участники: пользователи с флагом is_bot, созданные организатором в конкретной группе (users.bot_group_id).
// Здесь — только доступ к ним; пар (assignments) этот модуль не читает, поведение после жеребьёвки живёт в pairs/bots.ts.
import { and, eq, inArray } from 'drizzle-orm';
import type { DBorTx } from '../db/index.js';
import { memberships, users } from '../db/schema.js';
import { isUuid, notFound } from '../http.js';

/** Имена по умолчанию: понятно, что это бот, и не похоже на реальных людей. */
export const BOT_NAMES = [
  'Бот Айгерим', 'Бот Нурлан', 'Бот Сауле', 'Бот Арман', 'Бот Динара', 'Бот Ермек',
  'Бот Мадина', 'Бот Тимур', 'Бот Асель', 'Бот Данияр',
];

/** Бот этой группы, созданный в ней же; иначе 404. Проверку «вызывает организатор» делает вызывающий. */
export async function loadGroupBot(db: DBorTx, groupId: string, botId: string) {
  if (!isUuid(botId)) throw notFound('Бот не найден');
  const [row] = await db
    .select({ id: users.id, name: users.name, avatar: users.avatar })
    .from(users)
    .innerJoin(memberships, and(eq(memberships.userId, users.id), eq(memberships.groupId, groupId)))
    .where(and(eq(users.id, botId), eq(users.isBot, true), eq(users.botGroupId, groupId)));
  if (!row) throw notFound('Бот не найден');
  return row;
}

export async function botIdsAmong(db: DBorTx, ids: string[]): Promise<Set<string>> {
  if (!ids.length) return new Set();
  const rows = await db.select({ id: users.id }).from(users).where(and(inArray(users.id, ids), eq(users.isBot, true)));
  return new Set(rows.map((r) => r.id));
}

/** Группы удалены — боты, созданные в них, больше никому не нужны. */
export async function purgeBots(db: DBorTx, groupIds: string[]) {
  if (!groupIds.length) return;
  await db.delete(users).where(and(eq(users.isBot, true), inArray(users.botGroupId, groupIds)));
}
