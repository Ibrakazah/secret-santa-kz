import { Hono } from 'hono';
import { and, eq, isNull } from 'drizzle-orm';
import { AVATARS, TelegramAuthInput } from '../../shared/api.js';
import { users } from '../db/schema.js';
import { body, createSession, requireAuth, rateLimit, clientIp, HttpError, notFound, type AppEnv } from '../http.js';
import { verifyInitData, displayName } from '../telegram/initdata.js';
import { tgLang } from '../i18n.js';
import { toMe } from './auth.js';

export const tgapp = new Hono<AppEnv>();

/**
 * Вход из Telegram Mini App. Личность подтверждает подпись initData (токен бота знает только сервер);
 * для личных чатов chat id == user id, поэтому users.tgChatId одновременно ключ входа и адрес уведомлений.
 */
tgapp.post('/auth/telegram', async (c) => {
  const { db, env, now, rng } = c.get('deps');
  if (!env.TELEGRAM_BOT_TOKEN) throw notFound();
  const { initData } = await body(c, TelegramAuthInput);

  const v = verifyInitData(initData, env.TELEGRAM_BOT_TOKEN, now().getTime());
  if (!v.ok || v.user.isBot) {
    // По IP считаем только неудачные проверки: подпись подобрать нельзя, а мусорные запросы не должны запирать общий IP (NAT, школа) для настоящих входов.
    await rateLimit(db, `tgauth-ip:${clientIp(c)}`, 60, 600, now());
    throw new HttpError(401, 'unauthorized', 'Не удалось подтвердить вход через Telegram. Откройте приложение из чата с ботом ещё раз.');
  }
  await rateLimit(db, `tgauth-id:${v.user.id}`, 20, 600, now());

  const find = () => db.select().from(users).where(eq(users.tgChatId, v.user.id)).limit(1);
  let [u] = await find();
  if (!u) {
    const avatar = AVATARS[Math.floor(rng() * AVATARS.length)];
    // Фото и username Telegram не сохраняем. Гонку двух входов гасит уникальный индекс users_tg_uq.
    await db.insert(users).values({ name: displayName(v.user.firstName), avatar, tgChatId: v.user.id, lang: tgLang(v.user.languageCode) }).onConflictDoNothing();
    [u] = await find();
  }
  if (!u || u.isDemo || u.isBot || u.deletedAt) throw new HttpError(409, 'conflict', 'Этот Telegram нельзя использовать для входа');
  await createSession(c, u.id);
  return c.json(toMe(u, env));
});

/** Состояние привязки уведомлений (для вошедшего через Mini App всегда linked: true). */
tgapp.get('/me/telegram', requireAuth, (c) => {
  const { env } = c.get('deps');
  return c.json({ linked: c.get('user').tgChatId != null, configured: !!(env.TELEGRAM_BOT_TOKEN && env.TELEGRAM_BOT_USERNAME) });
});
