// Каталог подарков. Публично (для вошедших) — только approved; наполняют и модерируют кураторы (CURATOR_USER_IDS).
// Пакетная загрузка: куратор вставляет столбик ссылок → парсер + автотеги → карточки pending → быстрая проверка в таблице.
import { Hono } from 'hono';
import { and, asc, desc, eq, gt, inArray, isNull, or, sql, type SQL } from 'drizzle-orm';
import {
  CatalogBatchRecheckInput, CatalogBatchRecheckResult, CatalogImportInput, CatalogImportResult, CatalogPage, CatalogPatchInput,
  CatalogQueuePage, CatalogRecheckResult, CatalogReportResult, type CatalogStatus,
} from '../../shared/api.js';
import { BUDGET_BANDS, budgetBand, isBudgetBand, parseTags, tagsReadyToPublish } from '../../shared/catalog.js';
import { KZT_PER, storeOf } from '../../shared/stores.js';
import { catalogItems, catalogReports, users } from '../db/schema.js';
import { HttpError, body, isUuid, notFound, rateLimit, requireAuth, requireCurator, type AppEnv } from '../http.js';
import { catalogTuning, cleanPrice, importUrls, pool, recheckRow, RECHECK_PER_HOUR, REPORTS_MIN_ACCOUNT_AGE_H, REPORTS_TO_HIDE, TIMEOUT, toCurator, toPublic } from '../catalog/service.js';

export const catalogRoutes = new Hono<AppEnv>();

const csv = (v: string | undefined) => (v ?? '').split(',').map((s) => s.trim()).filter(Boolean);
const intParam = (v: string | undefined, def: number, min: number, max: number) => {
  const n = Number(v);
  return Number.isInteger(n) ? Math.min(max, Math.max(min, n)) : def;
};
const bad = (msg: string) => new HttpError(400, 'validation', msg);

// ---------- публичная выдача ----------
/** Цена карточки в тенге прямо в SQL (курсы из shared/stores.ts); неизвестная валюта даёт null. */
const priceKztSql = sql`(${catalogItems.price}::numeric * (case ${catalogItems.currency} ${sql.join(
  Object.entries(KZT_PER).map(([cur, rate]) => sql`when ${cur} then ${rate}::numeric`), sql` `)} else null end))`;
const optPrice = (v: string | undefined, name: string) => {
  if (v === undefined || v === '') return null;
  if (!/^\d{1,9}$/.test(v)) throw bad(`${name}: целое число тенге`);
  return Number(v);
};

/**
 * GET /catalog?tags=coffee,man&budget=5to15k&minPrice=3000&maxPrice=15000&limit=24&cursor=…
 * approved, по числу совпавших тегов, затем по свежести. Цены — в тенге: minPrice/maxPrice сравниваются с ценой в тенге
 * (для карточек в другой валюте — по ориентировочному курсу); карточки без цены не отсеиваются.
 */
catalogRoutes.get('/catalog', requireAuth, async (c) => {
  const { db } = c.get('deps');
  const { tags, unknown } = parseTags(csv(c.req.query('tags')));
  if (unknown.length) throw bad(`Неизвестные теги: ${unknown.join(', ')}`);
  const bands = csv(c.req.query('budget'));
  const badBand = bands.find((b) => !isBudgetBand(b));
  if (badBand) throw bad(`Неизвестная корзина бюджета: ${badBand.slice(0, 20)}. Допустимы: ${BUDGET_BANDS.map((b) => b.id).join(', ')}`);
  const minPrice = optPrice(c.req.query('minPrice'), 'minPrice');
  const maxPrice = optPrice(c.req.query('maxPrice'), 'maxPrice');
  const limit = intParam(c.req.query('limit'), 24, 1, 60);
  const cursor = c.req.query('cursor');
  const offset = cursor === undefined || cursor === '' ? 0 : /^\d{1,6}$/.test(cursor) ? Number(cursor) : NaN;
  if (Number.isNaN(offset)) throw bad('Плохой курсор');

  const arr = tags.length ? sql`array[${sql.join(tags.map((t) => sql`${t}`), sql`, `)}]::text[]` : null;
  const score = arr ? sql<number>`(select count(*)::int from unnest(${catalogItems.tags}) as u(x) where u.x = any(${arr}))` : sql<number>`0`;
  const where: SQL[] = [eq(catalogItems.status, 'approved')];
  if (arr) where.push(sql`${catalogItems.tags} && ${arr}`);
  // карточки без цены (корзины нет) не отсеиваем: так же ведёт себя клиент (fitsBudget)
  if (bands.length) where.push(or(inArray(catalogItems.budgetBand, bands), isNull(catalogItems.budgetBand))!);
  if (minPrice != null) where.push(sql`(${catalogItems.price} is null or ${priceKztSql} >= ${minPrice})`);
  if (maxPrice != null) where.push(sql`(${catalogItems.price} is null or ${priceKztSql} <= ${maxPrice})`);
  const rows = await db
    .select({ r: catalogItems, matched: score.as('matched') })
    .from(catalogItems)
    .where(and(...where))
    .orderBy(...(arr ? [desc(score)] : []), desc(sql`coalesce(${catalogItems.checkedAt}, ${catalogItems.createdAt})`), asc(catalogItems.id))
    .limit(limit + 1)
    .offset(offset);
  const more = rows.length > limit;
  return c.json(CatalogPage.parse({
    items: rows.slice(0, limit).map((x) => toPublic(x.r, Number(x.matched))),
    nextCursor: more ? String(offset + limit) : null,
  }));
});

// ---------- куратор ----------
catalogRoutes.post('/catalog/import', requireAuth, requireCurator, async (c) => {
  const { urls } = await body(c, CatalogImportInput);
  return c.json(CatalogImportResult.parse(await importUrls(c.get('deps'), c.get('user').id, urls)));
});

/** Очередь куратора: по умолчанию pending, старые первыми (keyset по (created_at, id) — одобренные карточки не сдвигают страницы). */
catalogRoutes.get('/catalog/queue', requireAuth, requireCurator, async (c) => {
  const { db } = c.get('deps');
  const st = c.req.query('status') ?? 'pending';
  if (!['pending', 'approved', 'rejected', 'all'].includes(st)) throw bad('status: pending, approved, rejected или all');
  const limit = intParam(c.req.query('limit'), 50, 1, 100);
  const where: SQL[] = [];
  if (st !== 'all') where.push(eq(catalogItems.status, st));
  if (c.req.query('recheck') === '1') where.push(eq(catalogItems.needsRecheck, true));
  const cursor = c.req.query('cursor');
  if (cursor) {
    const m = /^([^|]+)\|([0-9a-f-]{36})$/i.exec(Buffer.from(cursor, 'base64url').toString());
    const at = m ? new Date(m[1]) : null;
    if (!m || !at || Number.isNaN(at.getTime()) || !isUuid(m[2])) throw bad('Плохой курсор');
    where.push(or(gt(catalogItems.createdAt, at), and(eq(catalogItems.createdAt, at), gt(catalogItems.id, m[2])))!);
  }
  const rows = await db
    .select()
    .from(catalogItems)
    .where(and(...where))
    .orderBy(asc(catalogItems.createdAt), asc(catalogItems.id))
    .limit(limit + 1);
  const page = rows.slice(0, limit);
  const last = page[page.length - 1];
  const grouped = await db.select({ status: catalogItems.status, n: sql<number>`count(*)::int` }).from(catalogItems).groupBy(catalogItems.status);
  const counts = { pending: 0, approved: 0, rejected: 0 };
  for (const g of grouped) if (g.status in counts) counts[g.status as CatalogStatus] = Number(g.n);
  return c.json(CatalogQueuePage.parse({
    items: page.map(toCurator),
    nextCursor: rows.length > limit && last ? Buffer.from(`${last.createdAt.toISOString()}|${last.id}`).toString('base64url') : null,
    counts,
  }));
});

/** Повторный разбор пачки (например, «разобрать позже» после загрузки); общий бюджет времени как у импорта. */
catalogRoutes.post('/catalog/recheck', requireAuth, requireCurator, async (c) => {
  const deps = c.get('deps');
  const { ids } = await body(c, CatalogBatchRecheckInput);
  const uniq = [...new Set(ids)];
  await rateLimit(deps.db, `catalog-recheck:${c.get('user').id}`, RECHECK_PER_HOUR, 3600, deps.now(), uniq.length);
  const started = Date.now();
  const rows = await deps.db.select().from(catalogItems).where(inArray(catalogItems.id, uniq));
  const out = await pool(rows, catalogTuning.concurrency, started + catalogTuning.budgetMs - 300, (r) => recheckRow(deps, c.get('user').id, r));
  let refreshed = 0;
  let left = 0;
  const items = rows.map((r, i) => {
    const o = out[i];
    if (o === TIMEOUT) {
      left++;
      return r;
    }
    if (o.refreshed) refreshed++;
    return o.row;
  });
  return c.json(CatalogBatchRecheckResult.parse({ items: items.map(toCurator), refreshed, left }));
});

catalogRoutes.patch('/catalog/:id', requireAuth, requireCurator, async (c) => {
  const { db } = c.get('deps');
  const id = c.req.param('id');
  if (!isUuid(id)) throw notFound('Карточка не найдена');
  const input = await body(c, CatalogPatchInput);
  const [row] = await db.select().from(catalogItems).where(eq(catalogItems.id, id));
  if (!row) throw notFound('Карточка не найдена');

  const set: Partial<typeof catalogItems.$inferInsert> = {};
  let edited = false;
  if (input.title !== undefined) { set.title = input.title; edited = true; }
  if (input.imageUrl !== undefined) {
    if (input.imageUrl === null || input.imageUrl === '') set.imageUrl = null;
    else {
      let ok = false;
      try { ok = new URL(input.imageUrl).protocol === 'https:'; } catch { /* не ссылка */ }
      if (!ok) throw bad('Ссылка на картинку должна начинаться с https://');
      set.imageUrl = input.imageUrl;
    }
    edited = true;
  }
  if (input.tags !== undefined) {
    const { tags, unknown } = parseTags(input.tags);
    if (unknown.length) throw bad(`Неизвестные теги: ${unknown.join(', ')}`);
    set.tags = tags;
    edited = true;
  }
  if (input.price !== undefined || input.currency !== undefined) {
    const price = input.price !== undefined ? input.price : row.price;
    const cur = input.currency !== undefined ? input.currency : row.currency;
    if (price == null || price === 0) {
      set.price = null; set.currency = null; set.budgetBand = null;
    } else {
      const pc = cleanPrice(price, cur, storeOf(row.url)?.currency ?? 'KZT');
      set.price = pc.price; set.currency = pc.currency; set.budgetBand = budgetBand(pc.price, pc.currency);
    }
    if (input.price !== undefined) set.needsRecheck = false;
    edited = true;
  }
  const status = input.status ?? (row.status as CatalogStatus);
  if (status === 'approved') {
    const title = set.title ?? row.title;
    const tags = set.tags ?? row.tags;
    if (!title.trim()) throw bad('Нельзя одобрить карточку без названия');
    if (!tagsReadyToPublish(tags)) throw bad('Нельзя одобрить карточку без тегов: нужен хотя бы один интерес или «кому» из списка');
  }
  const changedStatus = status !== row.status;
  if (input.status !== undefined) {
    set.status = status;
    set.reviewedBy = c.get('user').id;
    // needsRecheck при решении не сбрасываем: карточка без данных остаётся помеченной, пока не придут цена/фото или куратор не введёт цену
  }
  if (edited) set.source = 'manual';
  if (status === 'approved' && changedStatus) set.reports = 0; // повторное одобрение сбрасывает счётчик, но строки жалоб остаются: те же аккаунты не смогут снять карточку снова
  if (!Object.keys(set).length) return c.json(toCurator(row));
  const updated = await db.transaction(async (tx) => {
    const [u] = await tx.update(catalogItems).set(set).where(eq(catalogItems.id, id)).returning();
    return u;
  });
  return c.json(toCurator(updated));
});

catalogRoutes.post('/catalog/:id/recheck', requireAuth, requireCurator, async (c) => {
  const deps = c.get('deps');
  const id = c.req.param('id');
  if (!isUuid(id)) throw notFound('Карточка не найдена');
  await rateLimit(deps.db, `catalog-recheck:${c.get('user').id}`, RECHECK_PER_HOUR, 3600, deps.now());
  const [row] = await deps.db.select().from(catalogItems).where(eq(catalogItems.id, id));
  if (!row) throw notFound('Карточка не найдена');
  const r = await recheckRow(deps, c.get('user').id, row);
  return c.json(CatalogRecheckResult.parse({ item: toCurator(r.row), refreshed: r.refreshed }));
});

// ---------- жалобы ----------
/**
 * «Неверная цена / не то / ссылка не работает»: одна жалоба на пользователя; на 3-й карточка уходит с выдачи в pending.
 * Жалобы аккаунтов моложе REPORTS_MIN_ACCOUNT_AGE_H часов записываются, но в счётчик не идут: регистрация бесплатна и без подтверждения,
 * иначе три свежих аккаунта вычищали бы выдачу. Строки жалоб не удаляются и при повторном одобрении: у куратора «иммунитет» от тех же аккаунтов.
 */
catalogRoutes.post('/catalog/:id/report', requireAuth, async (c) => {
  const { db, now } = c.get('deps');
  const id = c.req.param('id');
  if (!isUuid(id)) throw notFound('Карточка не найдена');
  const userId = c.get('user').id;
  await rateLimit(db, `catalog-report:${userId}`, 20, 3600, now());
  // жаловаться можно только на то, что видно в выдаче; про остальное сервер молчит так же, как про несуществующее
  const [row] = await db.select({ id: catalogItems.id }).from(catalogItems).where(and(eq(catalogItems.id, id), eq(catalogItems.status, 'approved')));
  if (!row) throw notFound('Карточка не найдена');
  const [me] = await db.select({ createdAt: users.createdAt }).from(users).where(eq(users.id, userId));
  const counts = !!me && now().getTime() - me.createdAt.getTime() >= REPORTS_MIN_ACCOUNT_AGE_H * 3600_000;
  const result = await db.transaction(async (tx) => {
    const ins = await tx.insert(catalogReports).values({ itemId: id, userId, createdAt: now() }).onConflictDoNothing().returning({ itemId: catalogReports.itemId });
    if (!ins.length) return { already: true, hidden: false };
    if (!counts) return { already: false, hidden: false };
    const [u] = await tx
      .update(catalogItems)
      .set({
        reports: sql`${catalogItems.reports} + 1`,
        status: sql`case when ${catalogItems.reports} + 1 >= ${REPORTS_TO_HIDE} and ${catalogItems.status} = 'approved' then 'pending' else ${catalogItems.status} end`,
      })
      .where(eq(catalogItems.id, id))
      .returning({ status: catalogItems.status });
    return { already: false, hidden: u?.status !== 'approved' };
  });
  return c.json(CatalogReportResult.parse({ ok: true, ...result }));
});
