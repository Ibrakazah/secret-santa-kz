import { Hono } from 'hono';
import { and, asc, eq, sql } from 'drizzle-orm';
import { WishItemInput, WishlistMetaInput, InterestsInput, type Wishlist, type WishItem } from '../../shared/api.js';
import { cleanInterestDetails } from '../../shared/quiz.js';
import type { DBorTx } from '../db/index.js';
import { memberships, wishlistItems } from '../db/schema.js';
import { convert } from '../../shared/stores.js';
import { body, requireAuth, notFound, isUuid, HttpError, type AppEnv } from '../http.js';
import { wishlistOwner } from './bots.js';

export const wishlistRoutes = new Hono<AppEnv>();

const MAX_ITEMS = 30;

/** Только тенге: цена в другой валюте пересчитывается по ориентировочному курсу, остальное — тенге. Цены нет — валюты тоже. */
function inTenge(input: WishItemInput): WishItemInput {
  if (input.price === undefined) return input;
  if (input.price === null) return { ...input, currency: null };
  const cur = input.currency ?? 'KZT';
  if (cur === 'KZT') return { ...input, currency: 'KZT' };
  const kzt = convert(input.price, cur, 'KZT');
  return kzt == null ? { ...input, currency: 'KZT' } : { ...input, price: kzt, currency: 'KZT' };
}

export const toItem = (r: typeof wishlistItems.$inferSelect): WishItem => ({
  id: r.id,
  title: r.title,
  comment: r.comment,
  url: r.url,
  imageUrl: r.imageUrl,
  price: r.price,
  currency: r.currency,
});

/** Вишлист пользователя в группе. Наружу — только своему владельцу или его дарителю (через /recipient). */
export async function loadWishlist(db: DBorTx, groupId: string, userId: string): Promise<Wishlist> {
  const items = await db
    .select()
    .from(wishlistItems)
    .where(and(eq(wishlistItems.groupId, groupId), eq(wishlistItems.userId, userId)))
    .orderBy(asc(wishlistItems.position), asc(wishlistItems.createdAt));
  const [m] = await db
    .select({ dontGift: memberships.dontGift, sizes: memberships.sizes, interestDetails: memberships.interestDetails })
    .from(memberships)
    .where(and(eq(memberships.groupId, groupId), eq(memberships.userId, userId)));
  return { items: items.map(toItem), dontGift: m?.dontGift ?? '', sizes: m?.sizes ?? '', interestDetails: cleanInterestDetails(m?.interestDetails ?? {}) };
}

// Все маршруты вишлиста работают и для бота организатора: ?asBot=<botId> (см. routes/bots.ts, wishlistOwner).
wishlistRoutes.get('/groups/:id/wishlist', requireAuth, async (c) => {
  const { db } = c.get('deps');
  const { group, userId } = await wishlistOwner(c, db);
  return c.json(await loadWishlist(db, group.id, userId));
});

wishlistRoutes.put('/groups/:id/wishlist/meta', requireAuth, async (c) => {
  const input = await body(c, WishlistMetaInput);
  const { db } = c.get('deps');
  const { group, userId } = await wishlistOwner(c, db);
  await db
    .update(memberships)
    .set({
      dontGift: input.dontGift,
      sizes: input.sizes,
      ...(input.interestDetails !== undefined ? { interestDetails: cleanInterestDetails(input.interestDetails) } : {}),
    })
    .where(and(eq(memberships.groupId, group.id), eq(memberships.userId, userId)));
  return c.json(await loadWishlist(db, group.id, userId));
});

// Ответы умного опросника (shared/quiz.ts): заменяются целиком; видны дарителю вместе с вишлистом.
wishlistRoutes.put('/groups/:id/wishlist/interests', requireAuth, async (c) => {
  const input = await body(c, InterestsInput);
  const { db } = c.get('deps');
  const { group, userId } = await wishlistOwner(c, db);
  await db
    .update(memberships)
    .set({ interestDetails: cleanInterestDetails(input.interestDetails) })
    .where(and(eq(memberships.groupId, group.id), eq(memberships.userId, userId)));
  return c.json(await loadWishlist(db, group.id, userId));
});

wishlistRoutes.post('/groups/:id/wishlist/items', requireAuth, async (c) => {
  const input = await body(c, WishItemInput);
  const { db } = c.get('deps');
  const { group, userId } = await wishlistOwner(c, db);
  const [{ n }] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(wishlistItems)
    .where(and(eq(wishlistItems.groupId, group.id), eq(wishlistItems.userId, userId)));
  if (Number(n) >= MAX_ITEMS) throw new HttpError(400, 'validation', `В вишлисте не больше ${MAX_ITEMS} позиций`);
  const [row] = await db
    .insert(wishlistItems)
    .values({ ...inTenge(input), groupId: group.id, userId, position: Number(n) })
    .returning();
  return c.json(toItem(row), 201);
});

async function ownItem(c: any) {
  const { db } = c.get('deps');
  const { group, userId } = await wishlistOwner(c, db);
  const itemId = c.req.param('itemId');
  if (!isUuid(itemId)) throw notFound('Позиция не найдена');
  const [row] = await db
    .select()
    .from(wishlistItems)
    .where(and(eq(wishlistItems.id, itemId), eq(wishlistItems.groupId, group.id), eq(wishlistItems.userId, userId)));
  if (!row) throw notFound('Позиция не найдена');
  return row as typeof wishlistItems.$inferSelect;
}

wishlistRoutes.patch('/groups/:id/wishlist/items/:itemId', requireAuth, async (c) => {
  const input = await body(c, WishItemInput);
  const row = await ownItem(c);
  const [upd] = await c.get('deps').db.update(wishlistItems).set(inTenge(input)).where(eq(wishlistItems.id, row.id)).returning();
  return c.json(toItem(upd));
});

wishlistRoutes.delete('/groups/:id/wishlist/items/:itemId', requireAuth, async (c) => {
  const row = await ownItem(c);
  await c.get('deps').db.delete(wishlistItems).where(eq(wishlistItems.id, row.id));
  return c.body(null, 204);
});
