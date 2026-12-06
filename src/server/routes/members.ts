// Состав группы до жеребьёвки: выход и удаление участников, пары-исключения («эти двое не дарят друг другу»).
import { Hono } from 'hono';
import { and, eq, or, inArray } from 'drizzle-orm';
import { ExclusionsBody } from '../../shared/api.js';
import type { DBorTx } from '../db/index.js';
import { groups, memberships, users, exclusions, wishlistItems, groupInvites, deliveryPrefs } from '../db/schema.js';
import { body, requireAuth, loadMember, loadOrganizer, notFound, conflict, forbidden, isUuid, type AppEnv } from '../http.js';
import { forbidDemoMemberRemoval } from '../bots/demoGuard.js';

export const membersRoutes = new Hono<AppEnv>();

/** Удаление участника из открытой группы: чистим вишлист и исключения. */
export async function removeMember(tx: DBorTx, groupId: string, userId: string) {
  await tx.delete(wishlistItems).where(and(eq(wishlistItems.groupId, groupId), eq(wishlistItems.userId, userId)));
  await tx.delete(exclusions).where(and(eq(exclusions.groupId, groupId), or(eq(exclusions.userA, userId), eq(exclusions.userB, userId))));
  await tx.delete(deliveryPrefs).where(and(eq(deliveryPrefs.groupId, groupId), eq(deliveryPrefs.userId, userId)));
  await tx.delete(memberships).where(and(eq(memberships.groupId, groupId), eq(memberships.userId, userId)));
  // в списке организатора человек снова «ждём»: иначе удалённый из группы числился бы вступившим
  await tx.update(groupInvites).set({ joinedUserId: null, joinedAt: null }).where(and(eq(groupInvites.groupId, groupId), eq(groupInvites.joinedUserId, userId)));
  // бот существует только внутри своей группы — вместе с участием удаляем и его самого
  await tx.delete(users).where(and(eq(users.id, userId), eq(users.isBot, true), eq(users.botGroupId, groupId)));
}

membersRoutes.delete('/groups/:id/members/:userId', requireAuth, async (c) => {
  const { db } = c.get('deps');
  const me = c.get('user').id;
  const target = c.req.param('userId');
  if (!isUuid(target)) throw notFound();
  const { group, isOrganizer } = await loadMember(db, c.req.param('id'), me);
  if (target === me && isOrganizer) throw conflict('Организатор не может выйти из группы — её можно только удалить');
  if (target !== me && !isOrganizer) throw forbidden('Удалять участников может только организатор');
  await forbidDemoMemberRemoval(db, group.id, target);
  await db.transaction(async (tx) => {
    // блокировка группы: жеребьёвка не пройдёт посередине удаления
    const [g] = await tx.select().from(groups).where(eq(groups.id, group.id)).for('share');
    if (g.status !== 'open') throw conflict('После жеребьёвки состав группы менять нельзя', 'already_drawn');
    if (target !== me) {
      const [member] = await tx.select({ userId: memberships.userId }).from(memberships).where(and(eq(memberships.groupId, group.id), eq(memberships.userId, target)));
      if (!member) throw notFound();
    }
    await removeMember(tx, group.id, target);
  });
  return c.body(null, 204);
});

membersRoutes.get('/groups/:id/exclusions', requireAuth, async (c) => {
  const { db } = c.get('deps');
  const { group } = await loadOrganizer(db, c.req.param('id'), c.get('user').id);
  const rows = await db.select().from(exclusions).where(eq(exclusions.groupId, group.id));
  return c.json({ pairs: rows.map((r) => [r.userA, r.userB]) });
});

membersRoutes.put('/groups/:id/exclusions', requireAuth, async (c) => {
  const input = await body(c, ExclusionsBody);
  const { db } = c.get('deps');
  const { group } = await loadOrganizer(db, c.req.param('id'), c.get('user').id);
  // пара неупорядочена: храним (меньший id, больший id), повторы и «сам с собой» отбрасываем
  const pairs = new Map<string, [string, string]>();
  for (const [a, b] of input.pairs) {
    if (a === b) continue;
    const [lo, hi] = a < b ? [a, b] : [b, a];
    pairs.set(`${lo}|${hi}`, [lo, hi]);
  }
  const ids = [...new Set([...pairs.values()].flat())];
  await db.transaction(async (tx) => {
    const [g] = await tx.select().from(groups).where(eq(groups.id, group.id)).for('share');
    if (g.status !== 'open') throw conflict('После жеребьёвки исключения менять нельзя', 'already_drawn');
    if (ids.length) {
      const found = await tx
        .select({ userId: memberships.userId })
        .from(memberships)
        .where(and(eq(memberships.groupId, group.id), inArray(memberships.userId, ids)));
      // кто-то успел выйти из группы — его пары молча отбрасываем, а не роняем сохранение
      const present = new Set(found.map((f) => f.userId));
      for (const [key, [lo, hi]] of pairs) if (!present.has(lo) || !present.has(hi)) pairs.delete(key);
    }
    await tx.delete(exclusions).where(eq(exclusions.groupId, group.id));
    if (pairs.size) {
      await tx.insert(exclusions).values([...pairs.values()].map(([userA, userB]) => ({ groupId: group.id, userA, userB })));
    }
  });
  return c.json({ pairs: [...pairs.values()] });
});
