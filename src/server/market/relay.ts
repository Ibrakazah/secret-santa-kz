// Казахстанский ретранслятор парсера: общая логика очереди заданий, кеша карточек и проверки результата.
// Схема пулл: прод (США) кладёт задание в БД, агент на ноутбуке в Казахстане забирает его, открывает страницу
// как обычный покупатель и возвращает разобранную карточку. Входящих туннелей к ноутбуку нет.
import { createHash } from 'node:crypto';
import { and, eq, gt, lt, sql } from 'drizzle-orm';
import { z } from 'zod';
import type { DB } from '../db/index.js';
import { jobState, productCache, relayJobs } from '../db/schema.js';
import { storeOf } from '../../shared/stores.js';
import type { UnfurlResult } from '../../shared/api.js';

export const RELAY_HEARTBEAT = 'relay-agent';
/** Агент считается живым, если опрашивал очередь не позже чем 45 с назад. */
export const HEARTBEAT_FRESH_SEC = 45;
export const CACHE_TTL_SEC = 24 * 3600;
/** Задание, которое никто не забрал за 2 минуты, никому не нужно: пользователь давно ушёл. */
export const PENDING_TTL_SEC = 120;
/** Состояние «в работе» старше этого срока считаем потерянным (агент упал) — подчищаем. */
const JUNK_TTL_SEC = 600;

/** Настройки ожидания в /unfurl; изменяемы, чтобы тесты не ждали по 6 секунд. */
/** claimHoldMs/claimStepMs — долгий опрос агента: Vercel Hobby даёт функции 10 с (maxDuration в vercel.json не задан), держим не дольше 5 с. */
/** budgetMs — общий бюджет /unfurl (прямой разбор + ожидание агента): лимит функции Vercel Hobby 10 с, держим запас. */
export const relayTuning = { budgetMs: 8500, waitMs: 6000, stepMs: 400, claimHoldMs: 5000, claimStepMs: 500 };

/** Не больше стольких ожидающих/взятых заданий на одного пользователя и во всей очереди: иначе один человек займёт агента (и домашний IP) своими ссылками. */
export const MAX_JOBS_PER_USER = 2;
export const MAX_JOBS_TOTAL = 40;
/** Меньше этого остатка бюджета запроса агента не ждём: задание ставим в очередь (пополнит кеш), а ответ отдаём сразу. */
export const MIN_WAIT_MS = 1000;

const TRACKING = /^(utm_.*|fbclid|gclid|yclid|ysclid|_openstat|mc_cid|mc_eid)$/i;

const isKaspi = (host: string) => host === 'kaspi.kz' || host.endsWith('.kaspi.kz');

/** Ссылка для ключа кеша: без utm-параметров и фрагмента, хост в нижнем регистре, параметры по алфавиту, без завершающего «/» (у Kaspi — всегда со слэшем).
 *  Для Kaspi карточка определяется путём (/shop/p/…), поэтому query отбрасываем целиком (например, ?c=<код города> из «Поделиться»). */
export function normalizeUrl(raw: string): string {
  const u = new URL(raw);
  u.hash = '';
  if (u.pathname.length > 1) u.pathname = u.pathname.replace(/\/+$/, '') || '/';
  if (isKaspi(u.hostname)) {
    u.search = '';
    if (!u.pathname.endsWith('/')) u.pathname += '/'; // каноничная форма Kaspi — со слэшем
    return u.toString();
  }
  const keep = [...u.searchParams.entries()].filter(([k]) => !TRACKING.test(k)).sort(([a], [b]) => a.localeCompare(b));
  u.search = '';
  for (const [k, v] of keep) u.searchParams.append(k, v);
  return u.toString();
}

export const urlHash = (normalized: string) => createHash('sha256').update(normalized).digest('hex');

/** Задание можно выдать агенту, только если это https-ссылка на известный магазин (агент ходит с домашнего IP). */
export function relayableUrl(raw: string): boolean {
  try {
    const u = new URL(raw);
    if (u.protocol !== 'https:' || storeOf(raw) === null) return false;
    // у Kaspi агенту нужны только карточки товаров: поиск, каталог и произвольные пути не выдаём
    return !isKaspi(u.hostname) || /^\/shop\/p\/[^/]+/.test(u.pathname);
  } catch {
    return false;
  }
}

const httpsUrl = z
  .string()
  .max(2000)
  .refine((v) => {
    try {
      return new URL(v).protocol === 'https:';
    } catch {
      return false;
    }
  }, 'Нужна https-ссылка');

/** Карточка от агента: всё, что попадёт к пользователям, проходит строгую проверку. */
export const RelayResult = z.object({
  title: z.string().trim().min(1).max(120),
  price: z.number().finite().positive().nullable(),
  currency: z.enum(['KZT', 'RUB', 'USD', 'EUR']).nullable(),
  imageUrl: httpsUrl.nullable(),
  priceNote: z.string().max(120).nullable().optional(),
  store: z.string().max(40).nullable().optional(),
  source: z.string().max(20).nullable().optional(),
});
export type RelayResult = z.infer<typeof RelayResult>;

export async function touchHeartbeat(db: DB, now: Date) {
  await db
    .insert(jobState)
    .values({ name: RELAY_HEARTBEAT, lastRunAt: now })
    .onConflictDoUpdate({ target: jobState.name, set: { lastRunAt: now } });
}

export async function agentAlive(db: DB, now: Date): Promise<boolean> {
  const rows = await db.select({ at: jobState.lastRunAt }).from(jobState).where(eq(jobState.name, RELAY_HEARTBEAT));
  return !!rows[0] && now.getTime() - rows[0].at.getTime() < HEARTBEAT_FRESH_SEC * 1000;
}

export async function putCache(db: DB, url: string, result: RelayResult, now: Date) {
  const norm = normalizeUrl(url);
  await db
    .insert(productCache)
    .values({ urlHash: urlHash(norm), url: norm, result, fetchedAt: now })
    .onConflictDoUpdate({ target: productCache.urlHash, set: { url: norm, result, fetchedAt: now } });
}

export async function getCache(db: DB, url: string, now: Date): Promise<RelayResult | null> {
  const cutoff = new Date(now.getTime() - CACHE_TTL_SEC * 1000);
  const rows = await db
    .select({ result: productCache.result })
    .from(productCache)
    .where(and(eq(productCache.urlHash, urlHash(normalizeUrl(url))), gt(productCache.fetchedAt, cutoff)));
  const parsed = rows[0] ? RelayResult.safeParse(rows[0].result) : null;
  return parsed?.success ? parsed.data : null;
}

/** Создаёт задание (или возвращает уже ожидающее для той же ссылки) и чистит мусор.
 *  null — лимит заданий пользователя или общий размер очереди исчерпан (ссылку не ставим, вызывающий отдаст запасной ответ). */
export async function enqueue(
  db: DB,
  url: string,
  now: Date,
  userId: string | null = null,
  limits: { perUser: number; total: number } = { perUser: MAX_JOBS_PER_USER, total: MAX_JOBS_TOTAL },
): Promise<string | null> {
  const norm = normalizeUrl(url);
  await db.delete(relayJobs).where(lt(relayJobs.createdAt, new Date(now.getTime() - JUNK_TTL_SEC * 1000)));
  const fresh = new Date(now.getTime() - PENDING_TTL_SEC * 1000);
  const same = await db
    .select({ id: relayJobs.id })
    .from(relayJobs)
    .where(and(eq(relayJobs.url, norm), gt(relayJobs.createdAt, fresh), sql`${relayJobs.status} in ('pending','claimed')`))
    .limit(1);
  if (same[0]) return same[0].id;
  const live = and(gt(relayJobs.createdAt, fresh), sql`${relayJobs.status} in ('pending','claimed')`);
  const [total] = await db.select({ n: sql<number>`count(*)::int` }).from(relayJobs).where(live);
  if (total.n >= limits.total) return null;
  if (userId) {
    const [mine] = await db.select({ n: sql<number>`count(*)::int` }).from(relayJobs).where(and(live, eq(relayJobs.userId, userId)));
    if (mine.n >= limits.perUser) return null;
  }
  const [row] = await db.insert(relayJobs).values({ url: norm, createdAt: now, userId }).returning({ id: relayJobs.id });
  return row.id;
}

type ClaimedRow = { id: unknown; url: unknown };

/** Атомарно выдаёт одно ожидающее задание; параллельные агенты не получат одно и то же (skip locked). */
export async function claimOne(db: DB, now: Date): Promise<{ id: string; url: string } | null> {
  const fresh = new Date(now.getTime() - PENDING_TTL_SEC * 1000).toISOString();
  // node-postgres отдаёт { rows }, PGlite в части версий — сразу массив; разбираем обе формы
  const res = (await db.execute(sql`
    update relay_jobs set status = 'claimed', claimed_at = ${now.toISOString()}::timestamptz
    where id = (
      select id from relay_jobs
      where status = 'pending' and created_at > ${fresh}::timestamptz
      order by created_at limit 1 for update skip locked
    )
    returning id, url`)) as unknown as { rows?: ClaimedRow[] } | ClaimedRow[];
  const row = (Array.isArray(res) ? res : res.rows ?? [])[0];
  return row ? { id: String(row.id), url: String(row.url) } : null;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Для /unfurl: достаёт карточку, которую мог бы дать ретранслятор. Порядок: кеш (24 ч) → живой агент → ожидание ответа.
 * Не успели — null (вызывающий вернёт название из адреса), а задание остаётся: агент положит результат в кеш для следующего раза.
 */
export async function viaRelay(
  db: DB,
  url: string,
  now: () => Date,
  opts: { userId?: string | null; budgetMs?: number } = {},
): Promise<{ result: RelayResult; fromCache: boolean } | null> {
  if (!relayableUrl(url)) return null;
  const cached = await getCache(db, url, now());
  if (cached) return { result: cached, fromCache: true };
  if (!(await agentAlive(db, now()))) return null;
  const id = await enqueue(db, url, now(), opts.userId ?? null);
  if (!id) return null;
  // ждём не дольше остатка общего бюджета запроса (Vercel Hobby — 10 с на всю функцию, часть уже ушла на прямой разбор)
  const wait = Math.min(relayTuning.waitMs, opts.budgetMs ?? Infinity);
  if (wait < MIN_WAIT_MS) return null;
  const deadline = Date.now() + wait;
  while (Date.now() < deadline) {
    await sleep(relayTuning.stepMs);
    const [job] = await db.select({ status: relayJobs.status, result: relayJobs.result }).from(relayJobs).where(eq(relayJobs.id, id));
    if (!job || job.status === 'failed') return null;
    if (job.status === 'done') {
      const parsed = RelayResult.safeParse(job.result);
      if (!parsed.success) return null;
      await putCache(db, url, parsed.data, now());
      return { result: parsed.data, fromCache: false };
    }
  }
  return null;
}

export function toUnfurl(r: RelayResult, storeId: string | null): UnfurlResult {
  return {
    title: r.title,
    imageUrl: r.imageUrl,
    price: r.price,
    currency: r.currency,
    partial: false,
    store: storeId,
    source: 'relay',
    ...(r.priceNote ? { priceNote: r.priceNote } : {}),
  };
}
