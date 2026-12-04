import { Hono } from 'hono';
import { sql } from 'drizzle-orm';
import { HttpError, isUuid, safeEqual, type AppEnv, type Deps, type Env } from './http.js';
import { auth } from './routes/auth.js';
import { groupsRoutes } from './routes/groups.js';
import { wishlistRoutes } from './routes/wishlist.js';
import { botsRoutes } from './routes/bots.js';
import { unfurlRoutes } from './routes/unfurl.js';
import { relayRoutes } from './routes/relay.js';
import { catalogRoutes } from './routes/catalog.js';
import { pairsRoutes } from './pairs/routes.js';
import { notifyRoutes } from './notify/routes.js';
import { runAllJobs, shouldRun } from './jobs.js';
import { resetDemo } from './demo.js';
import { flushOutbox } from './notify/events.js';

export function createApp(deps: Deps) {
  const app = new Hono<AppEnv>().basePath('/api');

  app.use('*', async (c, next) => {
    c.set('deps', deps);
    await next();
    if (!c.res.headers.get('Cache-Control')) c.header('Cache-Control', 'no-store');
    c.header('X-Content-Type-Options', 'nosniff');
    c.header('Referrer-Policy', 'same-origin');
  });

  // «Ленивый cron»: после запросов к API раз в минуту прогоняем фоновые задачи (страховка, если внешний cron молчит).
  app.use('*', async (c, next) => {
    await next();
    if (c.req.path === '/api/cron' || c.req.path === '/api/health' || c.req.path.startsWith('/api/relay/')) return; // агент опрашивает часто — не нагружаем его ленивым cron
    // Изменяющий запрос мог создать уведомления — досылаем их в Telegram сразу, не дожидаясь тика.
    if (c.req.method !== 'GET' && deps.telegram) {
      deps.defer(
        flushOutbox(deps.db, (id, t, l) => deps.telegram!.send(id, t, l), deps.env.PUBLIC_URL).catch((e) => console.error('tg flush failed', e?.message)),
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
      return c.json({ error: { code: err.code, message: err.message, details: err.details } }, err.status as any);
    }
    console.error(err);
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
  app.route('/', groupsRoutes);
  app.route('/', wishlistRoutes);
  app.route('/', botsRoutes);
  app.route('/', pairsRoutes);
  app.route('/', unfurlRoutes);
  app.route('/', relayRoutes);
  app.route('/', catalogRoutes);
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
    AI_MODELS: (p.AI_MODELS ?? 'anthropic/claude-haiku-5.5,deepseek/deepseek-v4.1-flash,google/gemma-4-31b-it:free')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
    CRON_SECRET: p.CRON_SECRET || undefined,
    RELAY_TOKEN: p.RELAY_TOKEN || undefined,
    DEMO_RESET: p.DEMO_RESET === '1',
    CURATOR_USER_IDS: (p.CURATOR_USER_IDS ?? '')
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter((s) => isUuid(s)),
  };
}
