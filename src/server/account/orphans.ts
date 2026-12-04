// Группы без единого живого человека. После жеребьёвки ушедшие становятся «призраками» (ADR о приватности),
// и группа, из которой удалились все люди, иначе осталась бы в базе навсегда — с чатами, вишлистами ботов и посылками.
import { sql } from 'drizzle-orm';
import type { DBorTx } from '../db/index.js';
import { groups, memberships, users } from '../db/schema.js';

/** Удаляет группы, где не осталось ни одного живого (не призрак, не бот, не удалён) участника. Возвращает их число. */
export async function purgeOrphanGroups(db: DBorTx): Promise<number> {
  const gone = await db
    .delete(groups)
    .where(
      sql`not exists (
        select 1 from ${memberships} m join ${users} u on u.id = m.user_id
        where m.group_id = ${groups.id} and m.ghost = false and u.is_bot = false and u.deleted_at is null
      )`,
    )
    .returning({ id: groups.id });
  if (gone.length) {
    // боты живут только внутри своей группы
    await db.delete(users).where(sql`${users.isBot} = true and ${users.botGroupId} in (${sql.join(gone.map((g) => sql`${g.id}`), sql`, `)})`);
  }
  return gone.length;
}
