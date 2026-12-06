import { timingSafeEqual } from 'node:crypto';
import { AsyncLocalStorage } from 'node:async_hooks';
import type { Context, MiddlewareHandler } from 'hono';
import type { ContentfulStatusCode } from 'hono/utils/http-status';
import { getCookie, setCookie, deleteCookie } from 'hono/cookie';
import { and, eq, gt, sql } from 'drizzle-orm';
import { z } from 'zod';
import type { ErrorCode } from '../shared/api.js';
import type { DB, DBorTx } from './db/index.js';
import { sessions, users, groups, memberships, rateLimits } from './db/schema.js';

// ---------- зависимости ----------
export type Env = {
  AUTH_MODE: 'mock' | 'real';
  /** Ежедневно сбрасывать демо-группы (на публичном демо, где демо-аккаунты общие). */
  DEMO_RESET?: boolean;
  PUBLIC_URL: string;
  TELEGRAM_BOT_TOKEN?: string;
  TELEGRAM_BOT_USERNAME?: string;
  TELEGRAM_WEBHOOK_SECRET?: string;
  OPENROUTER_API_KEY?: string;
  OPENAI_API_KEY?: string;
  OPENAI_MODEL?: string;
  AI_MODELS: string[];
  CRON_SECRET?: string;
  /** Токен агента-ретранслятора на ноутбуке; без него /api/relay/* отвечает 404. */
  RELAY_TOKEN?: string;
  /** id кураторов каталога подарков (uuid через запятую в env CURATOR_USER_IDS). Никого не хардкодим: без переменной кураторов нет. */
  CURATOR_USER_IDS?: string[];
  /** Источник базы идей подарков (JSON santa-ideas); по умолчанию shared/ideaSource.ts IDEAS_SOURCE_DEFAULT. Только https и только этот хост. */
  IDEAS_SOURCE_URL?: string;
};

/** link — адрес внутри приложения: уходит inline-кнопкой web_app (Mini App); buttonText — подпись кнопки (по умолчанию «Открыть»). */
export type TelegramClient = { send(chatId: number, text: string, link?: string | null, buttonText?: string): Promise<void> };
export type AiClient = {
  complete(input: { system: string; user: string; models: string[]; maxTokens?: number; timeoutMs?: number }): Promise<string>;
};

export type Deps = {
  db: DB;
  env: Env;
  now: () => Date;
  rng: () => number;
  telegram: TelegramClient | null;
  ai: AiClient | null;
  /** Фоновая работа после ответа (waitUntil на Vercel). */
  defer: (p: Promise<unknown>) => void;
  /** Получение HTML по ссылке (для unfurl), подменяется в тестах. */
  fetchPage?: (url: string) => Promise<string>;
  /** Получение JSON базы идей (синхронизация gift_ideas), подменяется в тестах. */
  fetchIdeasSource?: (url: string) => Promise<string>;
};

export type SessionUser = { id: string; name: string; avatar: string; isDemo: boolean; tgChatId: number | null; hasPassword: boolean; lang: string };
export type AppEnv = { Variables: { deps: Deps; user: SessionUser } };
export type C = Context<AppEnv>;
import { validationMessage, requestLang } from './validation.js';

// ---------- ошибки ----------
export class HttpError extends Error {
  constructor(public status: ContentfulStatusCode, public code: ErrorCode, message: string, public details?: unknown) {
    super(message);
  }
}
export const notFound = (what = 'Не найдено') => new HttpError(404, 'not_found', what);
export const forbidden = (msg = 'Недостаточно прав') => new HttpError(403, 'forbidden', msg);
export const conflict = (msg: string, code: ErrorCode = 'conflict') => new HttpError(409, code, msg);

export async function body<T extends z.ZodTypeAny>(c: C, schema: T): Promise<z.output<T>> {
  let raw: unknown = {};
  const text = await c.req.text();
  if (text) {
    try {
      // нулевой байт Postgres в text не принимает (500) — вырезаем из всех строк ещё до проверки схемой
      raw = JSON.parse(text, (_k, v) => (typeof v === 'string' && v.includes('\u0000') ? v.replaceAll('\u0000', '') : v));
    } catch {
      throw new HttpError(400, 'validation', 'Некорректный JSON');
    }
  }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    throw new HttpError(400, 'validation', validationMessage(requestLang(c.get('user'), c.req.header('accept-language')), issue), { path: issue?.path });
  }
  return parsed.data;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (s: string) => UUID.test(s);

// ---------- сессии ----------
const SESSION_DAYS = 30;

async function sha256(s: string) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return Buffer.from(buf).toString('hex');
}

export async function createSession(c: C, userId: string) {
  const { db, env, now } = c.get('deps');
  const raw = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64url');
  const expiresAt = new Date(now().getTime() + SESSION_DAYS * 86400_000);
  await db.insert(sessions).values({ idHash: await sha256(raw), userId, expiresAt });
  setCookie(c, 'sid', raw, {
    httpOnly: true,
    sameSite: 'Lax',
    secure: env.PUBLIC_URL.startsWith('https://'),
    path: '/',
    expires: expiresAt,
  });
}

export async function destroySession(c: C) {
  const raw = getCookie(c, 'sid');
  if (raw) await c.get('deps').db.delete(sessions).where(eq(sessions.idHash, await sha256(raw)));
  deleteCookie(c, 'sid', { path: '/' });
}

export async function currentUser(c: C): Promise<SessionUser | null> {
  const raw = getCookie(c, 'sid');
  if (!raw) return null;
  const { db, now } = c.get('deps');
  const rows = await db
    .select({ id: users.id, name: users.name, avatar: users.avatar, isDemo: users.isDemo, isBot: users.isBot, tgChatId: users.tgChatId, deletedAt: users.deletedAt, passwordHash: users.passwordHash, lang: users.lang })
    .from(sessions)
    .innerJoin(users, eq(users.id, sessions.userId))
    .where(and(eq(sessions.idHash, await sha256(raw)), gt(sessions.expiresAt, now())))
    .limit(1);
  const u = rows[0];
  if (!u || u.deletedAt || u.isBot) return null; // боты не входят в приложение
  return { id: u.id, name: u.name, avatar: u.avatar, isDemo: u.isDemo, tgChatId: u.tgChatId, hasPassword: !!u.passwordHash, lang: u.lang };
}

export const requireAuth: MiddlewareHandler<AppEnv> = async (c, next) => {
  const u = await currentUser(c);
  if (!u) throw new HttpError(401, 'unauthorized', 'Войдите, чтобы продолжить');
  c.set('user', u);
  await next();
};

// ---------- доступ к группе ----------
export type GroupRow = typeof groups.$inferSelect;
export type MembershipRow = typeof memberships.$inferSelect;

/** Группа + членство. Чужая и несуществующая группа — одинаковый 404 (инвариант №8). */
export async function loadMember(db: DB, groupId: string, userId: string) {
  if (!isUuid(groupId)) throw notFound('Группа не найдена');
  const rows = await db
    .select({ g: groups, m: memberships })
    .from(groups)
    .innerJoin(memberships, and(eq(memberships.groupId, groups.id), eq(memberships.userId, userId)))
    .where(eq(groups.id, groupId))
    .limit(1);
  const row = rows[0];
  if (!row || row.m.ghost) throw notFound('Группа не найдена');
  return { group: row.g, membership: row.m, isOrganizer: row.g.organizerId === userId };
}

export async function loadOrganizer(db: DB, groupId: string, userId: string) {
  const access = await loadMember(db, groupId, userId);
  if (!access.isOrganizer) throw forbidden('Это может только организатор');
  return access;
}

/** Живые участники группы (без призраков удалённых аккаунтов) — то, что упирается в MEMBERS_MAX. */
export async function countMembers(db: DBorTx, groupId: string) {
  const [{ n }] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(memberships)
    .where(and(eq(memberships.groupId, groupId), eq(memberships.ghost, false)));
  return Number(n);
}

// ---------- лимиты (в БД: серверлесс не держит память) ----------
/** cost — сколько единиц лимита занимает одно обращение (пакетная загрузка ссылок: по одной на ссылку). */
export async function rateLimit(db: DBorTx, key: string, limit: number, windowSec: number, now: Date, cost = 1) {
  const cutoff = new Date(now.getTime() - windowSec * 1000);
  const res = await db
    .insert(rateLimits)
    .values({ key, windowStart: now, count: cost })
    .onConflictDoUpdate({
      target: rateLimits.key,
      set: {
        count: sql`case when ${rateLimits.windowStart} < ${cutoff.toISOString()}::timestamptz then ${cost}::int else ${rateLimits.count} + ${cost}::int end`,
        windowStart: sql`case when ${rateLimits.windowStart} < ${cutoff.toISOString()}::timestamptz then ${now.toISOString()}::timestamptz else ${rateLimits.windowStart} end`,
      },
    })
    .returning({ count: rateLimits.count, windowStart: rateLimits.windowStart });
  if ((res[0]?.count ?? 0) > limit) {
    // когда окно освободится: отдаётся заголовком Retry-After (app.ts) и в details для текста на клиенте
    const start = res[0]?.windowStart ? new Date(res[0].windowStart).getTime() : now.getTime();
    const retryAfterSec = Math.max(1, Math.ceil((start + windowSec * 1000 - now.getTime()) / 1000));
    throw new HttpError(429, 'rate_limited', 'Слишком часто, попробуйте чуть позже', { retryAfterSec });
  }
}

/** Сегодняшняя дата (YYYY-MM-DD) в часовом поясе группы. */
export function todayIn(tz: string, now: Date) {
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
  } catch {
    return now.toISOString().slice(0, 10);
  }
}

/** IP клиента. На Vercel x-real-ip ставит сама платформа; x-forwarded-for клиент может подделать. */
export const clientIp = (c: { req: { header: (n: string) => string | undefined } }) =>
  c.req.header('x-real-ip') ?? c.req.header('x-vercel-forwarded-for')?.split(',')[0]?.trim() ?? 'local';

/** Сравнение секретов за постоянное время. */
export function safeEqual(a: string | undefined, b: string) {
  if (a === undefined) return false;
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

/**
 * Куратор каталога: только id из env, никаких флагов в базе и ролей по имени (имя пользователь меняет сам).
 * Демо-аккаунты куратором быть не могут: их id публичны (/auth/mock-users), а при AUTH_MODE=mock в них входит кто угодно.
 */
export const isCurator = (env: Env, user: { id: string; isDemo: boolean }) => !user.isDemo && !!env.CURATOR_USER_IDS?.includes(user.id);

export const requireCurator: MiddlewareHandler<AppEnv> = async (c, next) => {
  if (!isCurator(c.get('deps').env, c.get('user'))) throw forbidden('Только для кураторов каталога');
  await next();
};

/** IP текущего запроса для лимитов глубоко в коде (ИИ), без протаскивания через все вызовы. Ставит middleware в app.ts. */
export const requestCtx = new AsyncLocalStorage<{ ip: string }>();

/** Общий потолок вызовов ИИ на сайт в сутки — бережёт ключ. */
export const AI_GLOBAL_DAY = 300;
/** Потолок вызовов ИИ с одного IP в сутки: гостевые аккаунты бесплатны, и без него один IP выбирал общий потолок за всех. */
export const AI_PER_IP_DAY = 40;

/**
 * Бюджет ИИ: сначала лимит IP (отказ по нему не тратит общий потолок), потом общий потолок.
 * Вне запроса (cron, тесты без контекста) — только общий потолок.
 */
export async function aiBudget(db: DB, now: Date) {
  const ip = requestCtx.getStore()?.ip;
  if (ip) await rateLimit(db, `ai-ip:${ip}`, AI_PER_IP_DAY, 86400, now);
  await rateLimit(db, 'ai:global', AI_GLOBAL_DAY, 86400, now);
}
