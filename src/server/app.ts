import { Hono } from 'hono';
import { sql } from 'drizzle-orm';
import { HttpError, isUuid, safeEqual, clientIp, requestCtx, type AppEnv, type Deps, type Env } from './http.js';
import { auth } from './routes/auth.js';
import { tgapp } from './routes/tgapp.js';
import { groupsRoutes } from './routes/groups.js';
import { invitesRoutes } from './routes/invites.js';
import { inviteListRoutes } from './routes/inviteList.js';
import { membersRoutes } from './routes/members.js';
import { drawRoutes } from './routes/draw.js';
import { wishlistRoutes } from './routes/wishlist.js';
import { botsRoutes } from './routes/bots.js';
import { sandboxRoutes } from './routes/sandbox.js';
import { unfurlRoutes } from './routes/unfurl.js';
import { relayRoutes } from './routes/relay.js';
import { catalogRoutes } from './routes/catalog.js';
import { ideasRoutes } from './routes/ideas.js';
import { pairsRoutes } from './pairs/routes.js';
import { chatRoutes } from './pairs/chat.js';
import { revealRoutes } from './pairs/revealRoutes.js';
import { thanksRoutes } from './pairs/thanks.js';
import { giftIdeasRoutes } from './pairs/giftIdeas.js';
import { poolsRoutes } from './pairs/pools.js';
import { deliveryRoutes } from './pairs/delivery.js';
import { elfRoutes } from './pairs/elf.js';
import { guessRoutes } from './pairs/guess.js';
import { notifyRoutes } from './notify/routes.js';
import { runAllJobs, shouldRun } from './jobs.js';
import { resetDemo } from './demo.js';
import { flushOutbox } from './notify/events.js';

const BOOT_HEADER = 'x-santa-booting';
/** Ошибка именно установки соединения с базой (не запроса): данные точно не менялись, повтор безопасен даже для POST. */
type ErrorLike = { code?: unknown; message?: unknown; cause?: unknown } | null | undefined;
export function isConnectError(err: unknown): boolean {
  // драйвер заворачивает исходную ошибку в cause — смотрим несколько уровней
  for (let e = err as ErrorLike, i = 0; e && i < 4; e = e.cause as ErrorLike, i++) {
    if (e.code === 'ECONNREFUSED' || e.code === 'ENOTFOUND') return true;
    if (typeof e.message === 'string' && /timeout exceeded when trying to connect|Connection terminated due to connection timeout/i.test(e.message)) return true;
  }
  return false;
}

export function createApp(deps: Deps) {
  const app = new Hono<AppEnv>().basePath('/api');

  // IP запроса — в контекст для лимитов ИИ (http.ts, aiBudget)
  app.use('*', (c, next) => requestCtx.run({ ip: clientIp(c) }, next));
  app.use('*', async (c, next) => {
    c.set('deps', deps);
    await next();
    if (!c.res.headers.get('Cache-Control')) c.header('Cache-Control', 'no-store');
    c.header('X-Content-Type-Options', 'nosniff');
    c.header('Referrer-Policy', 'same-origin');
  });

  // Защита от CSRF (в т.ч. «входа в чужой аккаунт» через /auth/telegram): изменяющие запросы со страницы чужого сайта
  // отклоняем по Origin, а «простые» типы тела (форма, text/plain), которыми это делается без CORS-предзапроса, — по Content-Type.
  app.use('*', async (c, next) => {
    // Серверные вызовы по секрету (relay, вебхук, cron) не используют cookie — для них CSRF неактуален.
    const machine = /^\/api\/(relay\/|telegram\/webhook$|cron)/.test(c.req.path);
    if (!machine && c.req.method !== 'GET' && c.req.method !== 'HEAD' && c.req.method !== 'OPTIONS') {
      const origin = c.req.header('origin');
      if (origin) {
        let host = '';
        try { host = new URL(origin).host; } catch { /* «null» и мусор — чужой */ }
        const own = new Set([c.req.header('host'), new URL(c.req.url).host, new URL(deps.env.PUBLIC_URL).host]);
        if (!host || !own.has(host)) throw new HttpError(403, 'forbidden', 'Запрос с чужого сайта отклонён');
      }
      const ct = (c.req.header('content-type') ?? '').toLowerCase();
      if (/^(text\/plain|application\/x-www-form-urlencoded|multipart\/form-data)/.test(ct)) {
        throw new HttpError(415, 'validation', 'Ожидается application/json');
      }
    }
    await next();
  });

  // «Ленивый cron»: после запросов к API раз в минуту прогоняем фоновые задачи (страховка, если внешний cron молчит).
  app.use('*', async (c, next) => {
    await next();
    if (c.req.path === '/api/cron' || c.req.path === '/api/health' || c.req.path.startsWith('/api/relay/')) return; // агент опрашивает часто — не нагружаем его ленивым cron
    // Ночной пересев демо идёт внутренними запросами (http://internal): события пересева — не настоящие, в Telegram их не шлём
    if (new URL(c.req.url).host === 'internal') return;
    // Изменяющий запрос мог создать уведомления — досылаем их в Telegram сразу, не дожидаясь тика.
    if (c.req.method !== 'GET' && deps.telegram) {
      deps.defer(
        flushOutbox(deps.db, (id, t, l, b) => deps.telegram!.send(id, t, l, b), deps.env.PUBLIC_URL).catch((e) => console.error('tg flush failed', e?.message)),
      );
    }
    deps.defer(
      (async () => {
        if (await shouldRun(deps.db, 'tick', 60, deps.now())) await runAllJobs(deps);
      })().catch((e) => console.error('lazy jobs failed', e?.message)),
    );
  });

  app.onError((err, c) => {
    if (err instanceof HttpError) {
      const retry = (err.details as { retryAfterSec?: unknown } | undefined)?.retryAfterSec;
      if (err.status === 429 && typeof retry === 'number') c.header('Retry-After', String(retry));
      return c.json({ error: { code: err.code, message: err.message, details: err.details } }, err.status);
    }
    console.error(err);
    // База не ответила на соединение (холодный старт Neon): запрос до данных не дошёл — клиент безопасно повторит (lib/api.ts)
    if (isConnectError(err)) {
      c.header(BOOT_HEADER, '1');
      return c.json({ error: { code: 'internal', message: 'Сервер просыпается, повторите через секунду' } }, 503);
    }
    return c.json({ error: { code: 'internal', message: 'Что-то пошло не так. Попробуйте ещё раз.' } }, 500);
  });
  app.notFound((c) => c.json({ error: { code: 'not_found', message: 'Не найдено' } }, 404));

  app.get('/health', async (c) => {
    try {
      await deps.db.execute(sql`select 1`);
      return c.json({ ok: true, db: true });
    } catch {
      return c.json({ ok: false, db: false }, 503);
    }
  });

  // POST — для внешних пингеров, GET — для Vercel Cron (он шлёт GET с тем же Bearer CRON_SECRET).
  app.on(['GET', 'POST'], '/cron', async (c) => {
    const secret = deps.env.CRON_SECRET;
    if (!secret || !safeEqual(c.req.header('authorization'), `Bearer ${secret}`)) {
      return c.json({ error: { code: 'unauthorized', message: 'Нет доступа' } }, 401);
    }
    await shouldRun(deps.db, 'tick', 0, deps.now());
    const ran = await runAllJobs(deps);
    return c.json({ ran });
  });

  // Отдельный ночной cron: раз в сутки возвращает общие демо-аккаунты в исходное состояние (только в демо-режиме входа).
  app.on(['GET', 'POST'], '/cron/demo', async (c) => {
    const secret = deps.env.CRON_SECRET;
    if (!secret || !safeEqual(c.req.header('authorization'), `Bearer ${secret}`)) {
      return c.json({ error: { code: 'unauthorized', message: 'Нет доступа' } }, 401);
    }
    if (deps.env.AUTH_MODE !== 'mock' || !deps.env.DEMO_RESET) return c.json({ ran: [] });
    if (!(await shouldRun(deps.db, 'demo-reset', 20 * 3600, deps.now()))) return c.json({ ran: [] });
    const n = await resetDemo(deps.db, (path, init) => Promise.resolve(app.fetch(new Request('http://internal' + path, init))));
    return c.json({ ran: [`demo-reset:${n}`] });
  });

  app.route('/', auth);
  app.route('/', tgapp);
  app.route('/', sandboxRoutes);
  app.route('/', groupsRoutes);
  app.route('/', invitesRoutes);
  app.route('/', inviteListRoutes);
  app.route('/', membersRoutes);
  app.route('/', drawRoutes);
  app.route('/', wishlistRoutes);
  app.route('/', botsRoutes);
  app.route('/', pairsRoutes);
  app.route('/', chatRoutes);
  app.route('/', revealRoutes);
  app.route('/', thanksRoutes);
  app.route('/', giftIdeasRoutes);
  app.route('/', poolsRoutes);
  app.route('/', deliveryRoutes);
  app.route('/', elfRoutes);
  app.route('/', guessRoutes);
  app.route('/', unfurlRoutes);
  app.route('/', relayRoutes);
  app.route('/', catalogRoutes);
  app.route('/', ideasRoutes);
  app.route('/', notifyRoutes);
  return app;
}

export function envFromProcess(): Env {
  const p = process.env;
  return {
    AUTH_MODE: p.AUTH_MODE === 'real' ? 'real' : 'mock',
    PUBLIC_URL: (p.PUBLIC_URL ?? 'http://localhost:5173').replace(/\/$/, ''),
    TELEGRAM_BOT_TOKEN: p.TELEGRAM_BOT_TOKEN || undefined,
    TELEGRAM_BOT_USERNAME: p.TELEGRAM_BOT_USERNAME || undefined,
    TELEGRAM_WEBHOOK_SECRET: p.TELEGRAM_WEBHOOK_SECRET || undefined,
    OPENROUTER_API_KEY: p.OPENROUTER_API_KEY || undefined,
    OPENAI_API_KEY: p.OPENAI_API_KEY || undefined,
    OPENAI_MODEL: p.OPENAI_MODEL || 'gpt-4o-mini',
    AI_MODELS: (p.AI_MODELS ?? 'anthropic/claude-haiku-5.5,deepseek/deepseek-v4.1-flash,google/gemma-4-31b-it:free')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
    CRON_SECRET: p.CRON_SECRET || undefined,
    RELAY_TOKEN: p.RELAY_TOKEN || undefined,
    IDEAS_SOURCE_URL: p.IDEAS_SOURCE_URL || undefined,
    DEMO_RESET: p.DEMO_RESET === '1',
    CURATOR_USER_IDS: (p.CURATOR_USER_IDS ?? '')
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter((s) => isUuid(s)),
  };
}
