// Идеи подарка для Санты: ИИ-подборка по вишлисту получателя и подбор из базы идей по ответам опросника.
// В модель уходят только вишлист и бюджет — без имён участников (инвариант приватности).
import { Hono } from 'hono';
import type { SuggestResult } from '../../shared/api.js';
import { redactIdentity } from '../../shared/redact.js';
import type { DBorTx } from '../db/index.js';
import { requireAuth, conflict, type AppEnv } from '../http.js';
import { loadWishlist } from '../routes/wishlist.js';
import { translateIdeas, giftIdeas } from '../ai/ideas.js';
import { suggestForRequest } from '../ideas/service.js';
import { asLang } from '../i18n.js';
import { groupNames } from './redact.js';
import { giverPair } from './context.js';

export const giftIdeasRoutes = new Hono<AppEnv>();

/** Вишлист для модели: имена участников группы в свободном тексте маскируются, как в чате (UI обещает, что имена в помощника не уходят). */
export async function maskedWishlist(db: DBorTx, groupId: string, userId: string) {
  const wishlist = await loadWishlist(db, groupId, userId);
  const names = await groupNames(db, groupId);
  const redact = (s: string) => (s ? redactIdentity(s, names).text : s);
  return {
    ...wishlist,
    items: wishlist.items.map((i) => ({ ...i, title: redact(i.title), comment: i.comment ? redact(i.comment) : i.comment })),
    dontGift: redact(wishlist.dontGift),
    sizes: redact(wishlist.sizes),
  };
}

giftIdeasRoutes.post('/groups/:id/recipient/ideas', requireAuth, async (c) => {
  const deps = c.get('deps');
  const me = c.get('user').id;
  const { group, pair } = await giverPair(deps.db, c.req.param('id'), me);
  const wishlist = await maskedWishlist(deps.db, group.id, pair.receiverId);
  return c.json(await giftIdeas(deps, me, { wishlist, budget: group.budget, currency: 'KZT', lang: asLang(c.get('user').lang) }));
});

/** Перевод ИИ-подборки на язык Санты (вторым запросом — см. ai/ideas.ts). 409 — переводить нечего. */
giftIdeasRoutes.post('/groups/:id/recipient/ideas/translate', requireAuth, async (c) => {
  const deps = c.get('deps');
  const me = c.get('user').id;
  const lang = asLang(c.get('user').lang);
  const { group, pair } = await giverPair(deps.db, c.req.param('id'), me);
  if (lang === 'ru') throw conflict('Перевод не нужен');
  const wishlist = await maskedWishlist(deps.db, group.id, pair.receiverId);
  const translated = await translateIdeas(deps, me, { wishlist, budget: group.budget, currency: 'KZT', lang });
  if (!translated) throw conflict('Не получилось перевести идеи');
  return c.json(translated);
});

giftIdeasRoutes.get('/groups/:id/recipient/suggestions', requireAuth, async (c) => {
  const deps = c.get('deps');
  const { group, pair } = await giverPair(deps.db, c.req.param('id'), c.get('user').id);
  const wishlist = await loadWishlist(deps.db, group.id, pair.receiverId);
  // Только ответы и «что не дарить» получателя и бюджет группы.
  const out: SuggestResult = await suggestForRequest(deps.db, {
    interests: Object.keys(wishlist.interestDetails),
    interestDetails: wishlist.interestDetails,
    budget: group.budget,
    dontGift: wishlist.dontGift,
    kind: 'any',
    limit: 12,
  });
  return c.json(out);
});
