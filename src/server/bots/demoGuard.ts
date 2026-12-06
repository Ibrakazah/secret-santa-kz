// Защита демо-данных: общие демо-аккаунты, демо-группы и их участники (в том числе боты) остаются на месте,
// пока кто-то «пробует удаление». Новая группа и свой аккаунт удаляются как обычно.
// Раз в сутки cron всё равно пересоздаёт демо (src/server/demo.ts), но между сбросами сценарий не должен ломаться.
import { and, eq } from 'drizzle-orm';
import type { DBorTx } from '../db/index.js';
import { groups, users } from '../db/schema.js';
import { forbidden } from '../http.js';

/** Имена демо-групп начинаются с этого префикса (см. seedDemo). */
export const DEMO_GROUP_PREFIX = 'Демо:';
/** Финальную демо-группу сид раскрывает сразу при создании (через API) — для неё раннее раскрытие не запрещаем. */
export const DEMO_FINALE_NAME = 'Демо: раскрытие';

/** Общий демо-аккаунт удалить нельзя: им пользуются все, кто открыл сайт. */
export function forbidDemoAccountDeletion(user: { isDemo: boolean }) {
  if (user.isDemo) {
    throw forbidden('Это общий демо-аккаунт, его нельзя удалить. Чтобы попробовать удаление, создайте свой аккаунт.');
  }
}

/** Группа входит в демо-набор: её организатор — демо-аккаунт, а имя начинается с «Демо:». */
export async function isDemoGroup(db: DBorTx, groupId: string): Promise<boolean> {
  const [row] = await db
    .select({ id: groups.id })
    .from(groups)
    .innerJoin(users, eq(users.id, groups.organizerId))
    .where(and(eq(groups.id, groupId), eq(users.isDemo, true)));
  if (!row) return false;
  const [g] = await db.select({ name: groups.name }).from(groups).where(eq(groups.id, groupId));
  return !!g && g.name.startsWith(DEMO_GROUP_PREFIX);
}

export async function forbidDemoGroupDeletion(db: DBorTx, groupId: string) {
  if (await isDemoGroup(db, groupId)) {
    throw forbidden('Эта группа входит в демонстрационный набор и не удаляется. Создайте свою группу — её можно удалить.');
  }
}

/** Выход или удаление участника: в демо-группе нельзя трогать ботов и демо-аккаунты. */
export async function forbidDemoMemberRemoval(db: DBorTx, groupId: string, targetId: string) {
  if (!(await isDemoGroup(db, groupId))) return;
  const [t] = await db.select({ isBot: users.isBot, isDemo: users.isDemo }).from(users).where(eq(users.id, targetId));
  if (!t) return;
  if (t.isBot) throw forbidden('Боты демонстрационной группы остаются на месте. Создайте свою группу, чтобы попробовать их удаление.');
  if (t.isDemo) throw forbidden('Участники демонстрационной группы остаются на месте. Создайте свою группу, чтобы попробовать выход и удаление.');
}

/**
 * Раунд атак №45: общие демо-группы видят все проверяющие до ночного сброса. Переименование снимало префикс «Демо:»
 * (после чего группу можно было удалить), а отмена жеребьёвки и раннее раскрытие стирали сценарий у всех.
 * Жеребьёвка и исключения остаются: это и есть демо.
 */
export async function forbidDemoGroupChange(db: DBorTx, groupId: string) {
  if (await isDemoGroup(db, groupId)) {
    throw forbidden('Эта группа общая для всех проверяющих, её настройки, отмена жеребьёвки и раннее раскрытие выключены. Нажмите «Попробовать за минуту» — в своей группе можно всё.');
  }
}
