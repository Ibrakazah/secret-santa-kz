// Общее для ручек пар: «моя пара в этой группе» и карточка участника без утечек про удалённые аккаунты.
import { eq } from 'drizzle-orm';
import type { Avatar } from '../../shared/api.js';
import type { DB, DBorTx } from '../db/index.js';
import { users } from '../db/schema.js';
import { loadMember, notFound } from '../http.js';
import { asGiver, asReceiver } from './store.js';

export const GONE_NAME = 'Удалённый участник';
export const NOT_DRAWN = 'Жеребьёвка ещё не проведена';

/** Имя и аватар участника; удалённый аккаунт показываем обезличенно. */
export async function userCard(db: DBorTx, userId: string) {
  const [u] = await db.select({ name: users.name, avatar: users.avatar, deletedAt: users.deletedAt }).from(users).where(eq(users.id, userId));
  // в базе аватар — свободный text, но пишется только из zod-перечня AVATARS
  return { name: u?.deletedAt ? GONE_NAME : u?.name ?? GONE_NAME, avatar: (u?.avatar ?? 'gift') as Avatar, gone: !!u?.deletedAt };
}

/** Группа и пара, где я Санта. Нет пары — 404, как будто жеребьёвки не было. */
export async function giverPair(db: DB, groupId: string, me: string) {
  const { group } = await loadMember(db, groupId, me);
  const pair = await asGiver(db, group.id, me);
  if (!pair) throw notFound(NOT_DRAWN);
  return { group, pair };
}

/** Группа и пара, где я получатель. */
export async function receiverPair(db: DB, groupId: string, me: string) {
  const { group } = await loadMember(db, groupId, me);
  const pair = await asReceiver(db, group.id, me);
  if (!pair) throw notFound(NOT_DRAWN);
  return { group, pair };
}
