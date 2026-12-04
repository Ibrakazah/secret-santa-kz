import { Hono } from 'hono';
import { and, desc, eq, gt, inArray, isNull, sql } from 'drizzle-orm';
import { z } from 'zod';
import type { NotificationDTO, NotificationsPage } from '../../shared/api.js';
import { notifications, users, tgLinkTokens } from '../db/schema.js';
import { body, requireAuth, safeEqual, type AppEnv } from '../http.js';

export const notifyRoutes = new Hono<AppEnv>();

// DTO — белый список полей (инвариант №6): dedupe_key и прочее служебное наружу не уходит.
const toDTO = (n: typeof notifications.$inferSelect): NotificationDTO => ({
  id: n.id,
  kind: n.kind,
  title: n.title,
  body: n.body,
  link: n.link,
  at: n.createdAt.toISOString(),
  read: n.readAt != null,
});

notifyRoutes.get('/notifications', requireAuth, async (c) => {
  const { db } = c.get('deps');
  const userId = c.get('user').id;
  const rows = await db.select().from(notifications).where(eq(notifications.userId, userId)).orderBy(desc(notifications.createdAt)).limit(50);
  const [{ n }] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(notifications)
    .where(and(eq(notifications.userId, userId), isNull(notifications.readAt)));
  const out: NotificationsPage = { items: rows.map(toDTO), unread: Number(n) };
  return c.json(out);
});

notifyRoutes.post('/notifications/read', requireAuth, async (c) => {
  const { ids } = await body(c, z.object({ ids: z.array(z.string().uuid()).max(100).optional() }));
  const { db, now } = c.get('deps');
  const userId = c.get('user').id;
  await db
    .update(notifications)
    .set({ readAt: now() })
    .where(and(eq(notifications.userId, userId), isNull(notifications.readAt), ids?.length ? inArray(notifications.id, ids) : undefined));
  return c.body(null, 204);
});

// Telegram: /start <token> привязывает чат к аккаунту.
notifyRoutes.post('/telegram/webhook', async (c) => {
  const { db, env, telegram, now } = c.get('deps');
  if (!env.TELEGRAM_WEBHOOK_SECRET || !safeEqual(c.req.header('x-telegram-bot-api-secret-token'), env.TELEGRAM_WEBHOOK_SECRET)) {
    return c.body(null, 401);
  }
  const update: any = await c.req.json().catch(() => ({}));
  const msg = update?.message;
  const chatId: number | undefined = msg?.chat?.id;
  const text: string = msg?.text ?? '';
  if (!chatId) return c.json({ ok: true });
  // Код приходит через deep link (/start КОД) или обычным сообщением: если чат с ботом уже открыт,
  // Telegram-клиенты не всегда передают параметр start — тогда код из профиля просто вставляют в чат.
  const m = text.trim().match(/^(?:\/start\s+)?([A-Za-z0-9_-]{20,64})$/);
  if (!m) {
    await telegram?.send(chatId, 'Привет! Я присылаю уведомления «Тайного Санты». Откройте профиль в приложении, нажмите «Подключить Telegram» и пришлите сюда код оттуда.').catch(() => {});
    return c.json({ ok: true });
  }
  const [tok] = await db
    .select()
    .from(tgLinkTokens)
    .where(and(eq(tgLinkTokens.token, m[1]), isNull(tgLinkTokens.consumedAt), gt(tgLinkTokens.expiresAt, now())));
  if (!tok) {
    await telegram?.send(chatId, 'Код не подошёл или устарел (он действует 30 минут). Откройте профиль в приложении и нажмите «Подключить Telegram» ещё раз.').catch(() => {});
    return c.json({ ok: true });
  }
  await db.transaction(async (tx) => {
    await tx.update(users).set({ tgChatId: null }).where(eq(users.tgChatId, chatId)); // «последний побеждает»
    await tx.update(users).set({ tgChatId: chatId }).where(eq(users.id, tok.userId));
    await tx.update(tgLinkTokens).set({ consumedAt: now() }).where(eq(tgLinkTokens.token, tok.token));
    // старое не досылаем: в Telegram идут только уведомления после привязки
    await tx.update(notifications).set({ tgSentAt: now() }).where(and(eq(notifications.userId, tok.userId), isNull(notifications.tgSentAt)));
  });
  await telegram?.send(chatId, '🎄 Готово! Уведомления о жеребьёвке, сообщениях и дне вручения будут приходить сюда.').catch(() => {});
  return c.json({ ok: true });
});

export function telegramClient(token: string) {
  return {
    async send(chatId: number, text: string, link?: string | null) {
      const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: AbortSignal.timeout(8000),
        body: JSON.stringify({
          chat_id: chatId,
          text,
          parse_mode: 'HTML',
          ...(link && link.startsWith('https://') ? { reply_markup: { inline_keyboard: [[{ text: 'Открыть', url: link }]] } } : {}),
        }),
      });
      if (!res.ok) throw new Error(`telegram ${res.status}`);
    },
  };
}
