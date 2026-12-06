// /api/relay/* — API для агента-ретранслятора на ноутбуке в Казахстане (scripts/kz-relay.ts).
// Пулл-схема: агент сам ходит к нам, мы к нему — никогда. Доступ — Bearer RELAY_TOKEN; без токена в env эндпоинтов «нет» (404).
import { Hono } from 'hono';
import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import { HttpError, safeEqual, isUuid, type AppEnv, type C } from '../http.js';
import { relayJobs } from '../db/schema.js';
import { RelayResult, claimOne, relayTuning, putCache, relayableUrl, touchHeartbeat } from '../market/relay.js';
import { validationMessage, requestLang } from '../validation.js';

export const relayRoutes = new Hono<AppEnv>();

const MAX_BODY = 32_000;
const MAX_PUSH_BODY = 400_000;
const MAX_PUSH_ITEMS = 100;

relayRoutes.use('/relay/*', async (c, next) => {
  const token = c.get('deps').env.RELAY_TOKEN;
  if (!token) return c.json({ error: { code: 'not_found', message: 'Не найдено' } }, 404);
  if (!safeEqual(c.req.header('authorization'), `Bearer ${token}`)) {
    return c.json({ error: { code: 'unauthorized', message: 'Нет доступа' } }, 401);
  }
  await next();
});

/** JSON с жёстким лимитом размера: по заголовку и по фактической длине. */
async function limited<T extends z.ZodTypeAny>(c: C, schema: T, max: number): Promise<z.output<T>> {
  if (Number(c.req.header('content-length') ?? 0) > max) throw new HttpError(413, 'validation', 'Слишком большое тело запроса');
  const text = await c.req.text();
  if (text.length > max) throw new HttpError(413, 'validation', 'Слишком большое тело запроса');
  let raw: unknown = {};
  try {
    raw = text ? JSON.parse(text) : {};
  } catch {
    throw new HttpError(400, 'validation', 'Некорректный JSON');
  }
  const r = schema.safeParse(raw);
  if (!r.success) {
    const issue = r.error.issues[0];
    throw new HttpError(400, 'validation', validationMessage(requestLang(undefined, c.req.header('accept-language')), issue), { path: issue?.path });
  }
  return r.data;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

relayRoutes.post('/relay/claim', async (c) => {
  const { db, now } = c.get('deps');
  const deadline = Date.now() + relayTuning.claimHoldMs;
  await touchHeartbeat(db, now());
  for (;;) {
    const job = await claimOne(db, now());
    if (job) return c.json(job);
    if (Date.now() + relayTuning.claimStepMs >= deadline) return c.body(null, 204);
    await sleep(relayTuning.claimStepMs);
  }
});

const ResultInput = z.object({ id: z.string().refine(isUuid, 'Плохой id'), result: z.unknown().optional(), error: z.string().max(300).optional() });

relayRoutes.post('/relay/result', async (c) => {
  const { db, now } = c.get('deps');
  const input = await limited(c, ResultInput, MAX_BODY);
  const [job] = await db.select().from(relayJobs).where(eq(relayJobs.id, input.id));
  if (!job) throw new HttpError(404, 'not_found', 'Нет такого задания');
  if (job.status === 'done' || job.status === 'failed') return c.json({ ok: true, status: job.status });
  if (input.result === undefined) {
    // error без result (или пустой запрос) — задание проваливается
    await db.update(relayJobs).set({ status: 'failed', result: { error: input.error ?? 'unknown' } }).where(eq(relayJobs.id, job.id));
    return c.json({ ok: true, status: 'failed' });
  }
  const parsed = RelayResult.safeParse(input.result);
  if (!parsed.success) {
    await db.update(relayJobs).set({ status: 'failed', result: { error: 'invalid result' } }).where(and(eq(relayJobs.id, job.id)));
    const issue = parsed.error.issues[0];
    throw new HttpError(400, 'validation', `Результат не прошёл проверку: ${issue?.path.join('.') ?? ''} ${issue?.message ?? ''}`.trim());
  }
  await db.update(relayJobs).set({ status: 'done', result: parsed.data }).where(eq(relayJobs.id, job.id));
  // кладём в кеш сразу: даже если пользователь уже не ждёт, следующий запрос получит карточку мгновенно
  await putCache(db, job.url, parsed.data, now());
  return c.json({ ok: true, status: 'done' });
});

const PushInput = z.object({
  items: z
    .array(z.object({ url: z.string().max(2000).refine(relayableUrl, 'Ссылка должна быть https и вести на известный магазин'), result: RelayResult }))
    .min(1)
    .max(MAX_PUSH_ITEMS),
});

/** «Прогрев»: заранее залить готовые карточки в кеш (демо). */
relayRoutes.post('/relay/push', async (c) => {
  const { db, now } = c.get('deps');
  const { items } = await limited(c, PushInput, MAX_PUSH_BODY);
  for (const it of items) await putCache(db, it.url, it.result, now());
  return c.json({ ok: true, stored: items.length });
});
