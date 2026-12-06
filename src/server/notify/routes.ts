import { Hono, type Context } from 'hono';
import { and, desc, eq, gt, inArray, isNull, sql } from 'drizzle-orm';
import { z } from 'zod';
import type { NotificationDTO, NotificationsPage } from '../../shared/api.js';
import { notifications, users, tgLinkTokens } from '../db/schema.js';
import { sx, tgLang } from '../i18n.js';
import { body, requireAuth, safeEqual, rateLimit, type AppEnv } from '../http.js';
import { escapeHtml } from './events.js';

export const notifyRoutes = new Hono<AppEnv>();

// DTO — белый список полей (инвариант №6): dedupe_key и прочее служебное наружу не уходит.
// Текст — на текущем языке читателя; у старых записей (до колонки i18n) — как записан.
const toDTO = (n: typeof notifications.$inferSelect, lang: string): NotificationDTO => ({
  id: n.id,
  kind: n.kind,
  title: n.i18n?.[lang as 'ru']?.title ?? n.title,
  body: n.i18n?.[lang as 'ru']?.body ?? n.body,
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
  const out: NotificationsPage = { items: rows.map((r) => toDTO(r, c.get('user').lang)), unread: Number(n) };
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
  const { env } = c.get('deps');
  if (!env.TELEGRAM_WEBHOOK_SECRET || !safeEqual(c.req.header('x-telegram-bot-api-secret-token'), env.TELEGRAM_WEBHOOK_SECRET)) {
    return c.body(null, 401);
  }
  // Любой сбой разбора — всё равно 200: на 5xx Telegram повторяет обновление и копит очередь на этом же сбое.
  try {
    return await handleUpdate(c);
  } catch (e) {
    console.error('tg webhook failed', (e as Error)?.message);
    return c.json({ ok: true });
  }
});

async function handleUpdate(c: Context<AppEnv>) {
  const { db, env, telegram, now } = c.get('deps');
  // Обновление от Telegram — чужой JSON: каждое поле ниже проверяется typeof/isSafeInteger, поэтому any
  const update: any = await c.req.json().catch(() => ({}));
  const msg = update?.message;
  // Только личный чат с самим пользователем: группа как адрес уведомлений разослала бы пары всем её участникам.
  // Кривые поля (id строкой, text объектом) — молча 200: Telegram повторял бы «упавшее» обновление и копил очередь.
  const rawChat = msg?.chat?.id;
  const privateChat = msg?.chat?.type === 'private' && Number.isSafeInteger(rawChat) && rawChat > 0 && msg?.from?.id === rawChat;
  const chatId: number | undefined = privateChat ? rawChat : undefined;
  const text: string = typeof msg?.text === 'string' ? msg.text : '';
  // язык ответа: у привязанного — из профиля, иначе язык Telegram-клиента
  const [owner] = chatId ? await db.select({ lang: users.lang }).from(users).where(and(eq(users.tgChatId, chatId), isNull(users.deletedAt))).limit(1) : [];
  const L = owner ? (owner.lang as 'ru' | 'kk' | 'en') : tgLang(msg?.from?.language_code);
  if (!chatId) return c.json({ ok: true });
  // Один чат не должен гонять нас по базе и отправкам бесконечно (спам /start, подбор кода): сверх лимита молчим, но отвечаем 200.
  try {
    await rateLimit(db, `tgwh:${chatId}`, 20, 60, now());
  } catch {
    return c.json({ ok: true });
  }
  // Код приходит через deep link (/start КОД) или обычным сообщением: если чат с ботом уже открыт,
  // Telegram-клиенты не всегда передают параметр start — тогда код из профиля просто вставляют в чат.
  const t = text.trim();
  const base = env.PUBLIC_URL;
  // Mini App: /start join_КОД открывает группу прямо в Telegram, обычный /start — главную. Это не привязка: вход идёт по initData.
  const join = t.match(/^\/start(?:@\w+)?\s+join_([A-Za-z0-9]{6}|[A-Za-z0-9]{8})$/);
  if (join) {
    await telegram?.send(chatId, sx(L, '🎁 Вас позвали в игру «Тайный Санта». Откройте группу, чтобы вступить.'), `${base}/j/${join[1].toUpperCase()}`, sx(L, 'Открыть группу')).catch(() => {});
    return c.json({ ok: true });
  }
  if (/^\/start(?:@\w+)?$/.test(t)) {
    await telegram?.send(chatId, sx(L, '🎄 Привет! «Тайный Санта» открывается прямо здесь, без отдельного приложения. Чтобы подключить уведомления без входа через приложение, пришлите сюда код из профиля.'), base, sx(L, 'Открыть Тайного Санту')).catch(() => {});
    return c.json({ ok: true });
  }
  const m = t.match(/^(?:\/start\s+)?([A-Za-z0-9_-]{20,64})$/);
  if (!m) {
    await telegram?.send(chatId, sx(L, 'Привет! Я присылаю уведомления «Тайного Санты». Откройте приложение кнопкой ниже; код привязки, если нужен, берётся в профиле — пришлите его сюда.'), base, sx(L, 'Открыть Тайного Санту')).catch(() => {});
    return c.json({ ok: true });
  }
  const [tok] = await db
    .select()
    .from(tgLinkTokens)
    .where(and(eq(tgLinkTokens.token, m[1]), isNull(tgLinkTokens.consumedAt), gt(tgLinkTokens.expiresAt, now())));
  if (!tok) {
    await telegram?.send(chatId, sx(L, 'Код не подошёл или устарел (он действует 30 минут). Откройте профиль в приложении и нажмите «Подключить Telegram» ещё раз.')).catch(() => {});
    return c.json({ ok: true });
  }
  // Код по ссылке t.me/бот?start=КОД из чата, за которым ещё нет аккаунта, сразу не привязываем: tgChatId — ключ входа
  // в Mini App, и чужая ссылка сделала бы так, что открывший её потом входил бы в аккаунт автора ссылки.
  // Показываем, к чьему аккаунту привязка, и просим прислать код сообщением — это осознанное «да».
  if (/^\/start\s/.test(t)) {
    const [mine] = await db.select({ id: users.id }).from(users).where(and(eq(users.tgChatId, chatId), isNull(users.deletedAt))).limit(1);
    if (!mine) {
      const [acc] = await db.select({ name: users.name }).from(users).where(eq(users.id, tok.userId));
      await telegram
        ?.send(chatId, sx(L, 'Подключить уведомления к аккаунту «{name}»? Если это ваш аккаунт, отправьте сюда код ещё раз обычным сообщением: {code}', { name: escapeHtml(acc?.name ?? ''), code: tok.token }))
        .catch(() => {});
      return c.json({ ok: true });
    }
  }
  // Чат, который уже принадлежит другому живому аккаунту, не отбираем: tgChatId — ключ входа из Mini App,
  // и иначе чужая ссылка t.me/бот?start=КОД подменила бы личность владельца чата.
  const linked = await db.transaction(async (tx) => {
    const [holder] = await tx.select({ id: users.id }).from(users).where(and(eq(users.tgChatId, chatId), isNull(users.deletedAt))).limit(1);
    if (holder && holder.id !== tok.userId) return false;
    await tx.update(users).set({ tgChatId: chatId }).where(eq(users.id, tok.userId));
    await tx.update(tgLinkTokens).set({ consumedAt: now() }).where(eq(tgLinkTokens.token, tok.token));
    // старое не досылаем: в Telegram идут только уведомления после привязки
    await tx.update(notifications).set({ tgSentAt: now() }).where(and(eq(notifications.userId, tok.userId), isNull(notifications.tgSentAt)));
    return true;
  }).catch(() => false); // гонка за уникальный индекс users_tg_uq — тоже отказ
  if (!linked) {
    await telegram?.send(chatId, sx(L, 'Этот Telegram уже подключён к другому аккаунту «Тайного Санты», поэтому код не принят. Свой аккаунт откройте кнопкой ниже: вход через Telegram работает без кода.'), base, sx(L, 'Открыть Тайного Санту')).catch(() => {});
    return c.json({ ok: true });
  }
  await telegram?.send(chatId, sx(L, '🎄 Готово! Уведомления о жеребьёвке, сообщениях и дне вручения будут приходить сюда.')).catch(() => {});
  return c.json({ ok: true });
}

const TG_MAX = 4096;
const unHtml = (s: string) => s.replace(/<[^>]*>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');

export function telegramClient(token: string) {
  return {
    async send(chatId: number, text: string, link?: string | null, buttonText = 'Открыть') {
      // web_app: ссылка открывается как Mini App внутри Telegram (только https), а не во внешнем браузере.
      const markup = link && link.startsWith('https://') ? { reply_markup: { inline_keyboard: [[{ text: buttonText.slice(0, 64), web_app: { url: link } }]] } } : {};
      const post = (payload: Record<string, unknown>) =>
        fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: AbortSignal.timeout(4000), // досылка укладывается в 6 с бюджета функции
          body: JSON.stringify({ chat_id: chatId, ...payload, ...markup }),
        });
      // Лимит Telegram — 4096 знаков: обрезка посреди тега ломает разметку, поэтому длинное сразу шлём простым текстом.
      let res = text.length <= TG_MAX ? await post({ text, parse_mode: 'HTML' }) : null;
      // 400 «can't parse entities» (разметка не прошла): повторяем тем же текстом без разметки, чем терять уведомление.
      if (!res || res.status === 400) res = await post({ text: unHtml(text).slice(0, TG_MAX) });
      if (!res.ok) throw Object.assign(new Error(`telegram ${res.status}`), { status: res.status });
    },
  };
}
