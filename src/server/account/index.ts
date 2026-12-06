// Удаление аккаунта.
// open-группы: участник удаляется полностью (вишлист, исключения); организаторство передаётся.
// drawn/revealed: участник становится «призраком», пары и чат НЕ меняются —
// перестановка пар раскрыла бы цепочку (даритель узнал бы, кому дарил удалённый).
import { and, asc, eq, inArray, ne } from 'drizzle-orm';
import type { DB } from '../db/index.js';
import { users, sessions, memberships, groups, wishlistItems, tgLinkTokens, catalogReports, thanks, deliveryPrefs, pools, poolContributions, santaGuesses } from '../db/schema.js';
import { removeMember } from '../routes/members.js';
import { purgeBots } from '../bots/store.js';
import { asGiver, asReceiver } from '../pairs/store.js';
import { onRecipientGone } from '../notify/events.js';
import { purgeOrphanGroups } from './orphans.js';

export async function deleteAccount(db: DB, userId: string) {
  await db.transaction(async (tx) => {
    // пункты выдачи — личные данные, призраку они не нужны ни в одной группе
    await tx.delete(deliveryPrefs).where(eq(deliveryPrefs.userId, userId));
    const mine = await tx
      .select({ g: groups })
      .from(memberships)
      .innerJoin(groups, eq(groups.id, memberships.groupId))
      .where(eq(memberships.userId, userId));

    for (const { g: stale } of mine) {
      // статус читаем под блокировкой: жеребьёвка могла пройти между выборкой и блокировкой
      const [g] = await tx.select().from(groups).where(eq(groups.id, stale.id)).for('update');
      if (!g) continue;
      if (g.status === 'open') {
        await removeMember(tx, g.id, userId);
        if (g.organizerId === userId) {
          const [next] = await tx
            .select({ userId: memberships.userId })
            .from(memberships)
            .innerJoin(users, eq(users.id, memberships.userId))
            .where(and(eq(memberships.groupId, g.id), eq(memberships.ghost, false), eq(users.isBot, false), ne(memberships.userId, userId)))
            .orderBy(asc(memberships.joinedAt))
            .limit(1);
          if (next) await tx.update(groups).set({ organizerId: next.userId }).where(eq(groups.id, g.id));
          else {
            await tx.delete(groups).where(eq(groups.id, g.id));
            await purgeBots(tx, [g.id]);
          }
        }
      } else {
        await tx
          .update(memberships)
          .set({ ghost: true, sizes: '', dontGift: '', interestDetails: {}, revealConsent: false })
          .where(and(eq(memberships.groupId, g.id), eq(memberships.userId, userId)));
        await tx.delete(wishlistItems).where(and(eq(wishlistItems.groupId, g.id), eq(wishlistItems.userId, userId)));
        // до раскрытия догадка ушедшего — тайна, стираем; после раскрытия это часть итога игры, она уже видна всем
        if (g.status === 'drawn') await tx.delete(santaGuesses).where(and(eq(santaGuesses.groupId, g.id), eq(santaGuesses.userId, userId)));
        if (g.status === 'drawn') {
          // складчина (ADR-37) до раскрытия: сбор ушедшего Санты НЕ удаляем. Он виден всем, кроме получателя,
          // и его исчезновение одновременно с появлением «призрака» выдало бы пару «призрак → получатель сбора».
          // Сбор остаётся без ведущего до раскрытия; обещания денег самого ушедшего больше не в силе.
          const ids = (await tx.select({ id: pools.id }).from(pools).where(eq(pools.groupId, g.id))).map((p) => p.id);
          if (ids.length) await tx.delete(poolContributions).where(and(inArray(poolContributions.poolId, ids), eq(poolContributions.userId, userId)));
        }
        if (g.organizerId === userId) {
          const [next] = await tx
            .select({ userId: memberships.userId })
            .from(memberships)
            .innerJoin(users, eq(users.id, memberships.userId))
            .where(and(eq(memberships.groupId, g.id), eq(memberships.ghost, false), eq(users.isBot, false)))
            .orderBy(asc(memberships.joinedAt))
            .limit(1);
          if (next) await tx.update(groups).set({ organizerId: next.userId }).where(eq(groups.id, g.id));
        }
        // Получателя ушедшего Санты НЕ уведомляем: вместе со списком участников это выдало бы, кто был его Сантой.
        const receiving = await asReceiver(tx, g.id, userId);
        if (receiving) {
          await onRecipientGone(tx, g, receiving.giverId);
          // Фото к благодарности — личные данные автора (на снимке может быть он сам): стираем, текст остаётся как остаётся чат.
          await tx.update(thanks).set({ photo: null }).where(eq(thanks.assignmentId, receiving.id));
        }
      }
    }

    await tx.delete(catalogReports).where(eq(catalogReports.userId, userId));
    await tx.delete(sessions).where(eq(sessions.userId, userId));
    await tx.delete(tgLinkTokens).where(eq(tgLinkTokens.userId, userId));
    await tx
      .update(users)
      .set({ name: 'Удалённый пользователь', email: null, passwordHash: null, tgChatId: null, isDemo: false, deletedAt: new Date() })
      .where(eq(users.id, userId));
    // был последним живым человеком в группе после жеребьёвки — группа больше никому не нужна
    await purgeOrphanGroups(tx);
  });
}
