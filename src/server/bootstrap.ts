// Сборка зависимостей из окружения — общая для локального сервера и Vercel.
import { and, eq } from 'drizzle-orm';
import { createDb, type DB } from './db/index.js';
import { users } from './db/schema.js';
import { createApp, envFromProcess } from './app.js';
import { cryptoRng } from './draw/algorithm.js';
import { openAiClient, openRouterClient } from './ai/ideas.js';
import { telegramClient } from './notify/routes.js';
import { DEMO_USERS } from './routes/auth.js';
import type { Deps } from './http.js';

/** Демо-пользователи для мок-входа — создаются идемпотентно. */
export async function seedDemoUsers(db: DB) {
  for (const d of DEMO_USERS) {
    const found = await db.select({ id: users.id }).from(users).where(and(eq(users.isDemo, true), eq(users.name, d.name)));
    if (!found.length) await db.insert(users).values({ name: d.name, avatar: d.avatar, isDemo: true });
  }
}

export async function bootstrap(defer: (p: Promise<unknown>) => void) {
  const env = envFromProcess();
  if (process.env.VERCEL && !process.env.DATABASE_URL) throw new Error('DATABASE_URL не задан: на Vercel нужен Postgres (Neon)');
  const url = process.env.DATABASE_URL ?? 'pglite:.data/db';
  const db = await createDb(url, { migrate: url.startsWith('pglite:') });
  if (env.AUTH_MODE === 'mock') await seedDemoUsers(db);
  const deps: Deps = {
    db,
    env,
    now: () => new Date(),
    rng: cryptoRng,
    telegram: env.TELEGRAM_BOT_TOKEN ? telegramClient(env.TELEGRAM_BOT_TOKEN) : null,
    // ключ OpenAI важнее: если задан, идём напрямую в OpenAI, иначе — через OpenRouter
    ai: env.OPENAI_API_KEY
      ? openAiClient(env.OPENAI_API_KEY, env.OPENAI_MODEL ?? 'gpt-4o-mini')
      : env.OPENROUTER_API_KEY
        ? openRouterClient(env.OPENROUTER_API_KEY, env.PUBLIC_URL)
        : null,
    defer,
  };
  return createApp(deps);
}
