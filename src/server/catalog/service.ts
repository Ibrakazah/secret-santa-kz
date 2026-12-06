// Краудсорсный каталог подарков: разбор ссылок (пакетами), создание карточек, повторный разбор, перевод в DTO.
// Здесь нет HTTP: маршруты — routes/catalog.ts, сид — scripts/seed-catalog.ts. Парсер тот же, что у /unfurl (unfurlProduct),
// для Kaspi/Ozon и прочих магазинов, закрытых от нашего сервера, — кеш и ретранслятор из market/relay.ts.
import { isIP } from 'node:net';
import { and, eq, inArray } from 'drizzle-orm';
import {
  CuratorItem, CatalogItem, type CatalogImportResult, type CatalogImportRow,
} from '../../shared/api.js';
import { budgetBand } from '../../shared/catalog.js';
import { convert, storeOf } from '../../shared/stores.js';
import type { DB } from '../db/index.js';
import { catalogItems } from '../db/schema.js';
import { rateLimit, type Deps } from '../http.js';
import { agentAlive, enqueue, getCache, normalizeUrl, relayableUrl, urlHash, type RelayResult } from '../market/relay.js';
import { safeFetchHtml, titleFromUrl, unfurlProduct } from '../routes/unfurl.js';
import { suggestTags, type TagSource } from './tags.js';
import { clipText } from '../../shared/text.js';

export type CatalogRow = typeof catalogItems.$inferSelect;

/** Настройки пакетной загрузки; изменяемы, чтобы тесты не ждали по 8 секунд. */
export const catalogTuning = {
  /** общий бюджет одного запроса: функция Vercel Hobby живёт 10 с */
  budgetMs: 8000,
  /** сколько времени из бюджета оставляем ИИ-автотегам */
  aiShareMs: 2500,
  concurrency: 4,
};
/** ~2000 карточек на двоих: 200 в час значило бы 5 часов чистой загрузки; серверу хватает бюджета 8 с на запрос, а не лимита. */
export const IMPORT_PER_HOUR = 1000;
export const RECHECK_PER_HOUR = 300;
export const REPORTS_TO_HIDE = 3;
/** Жалобы аккаунтов моложе этого возраста (часы) не засчитываются в счётчик. */
export const REPORTS_MIN_ACCOUNT_AGE_H = 24;
/** Заданий агенту на куратора и в очереди: пачка из 50 ссылок Kaspi должна встать целиком (у обычного пользователя — 2 и 40). */
export const CURATOR_JOB_LIMITS = { perUser: 60, total: 120 };
const CURRENCIES = ['KZT', 'RUB', 'USD', 'EUR'];

// ---------- ссылка ----------
export type CheckedUrl = { ok: true; url: string; hash: string } | { ok: false; reason: string };

/** Мусор вокруг ссылки из столбика: пробелы, кавычки, скобки, запятые и точки с запятой в конце. */
const tidy = (s: string) => s.trim().replace(/^[<"'«(\s]+|[>"'»),;\s]+$/g, '');

/**
 * Предварительная проверка до любой сети: только https, без логина и порта, не IP-адрес и не внутреннее имя.
 * Сама сеть всё равно идёт через safeFetch (проверка адреса при соединении, редиректов и размера) — это второй рубеж.
 */
export function checkCatalogUrl(raw: string): CheckedUrl {
  const s = tidy(String(raw));
  if (!s) return { ok: false, reason: 'Пустая строка' };
  if (s.length > 2000) return { ok: false, reason: 'Слишком длинная ссылка' };
  let u: URL;
  try {
    u = new URL(s);
  } catch {
    return { ok: false, reason: 'Это не ссылка' };
  }
  if (u.protocol !== 'https:') return { ok: false, reason: 'Нужна https-ссылка' };
  if (u.username || u.password) return { ok: false, reason: 'В ссылке не должно быть логина и пароля' };
  if (u.port) return { ok: false, reason: 'Ссылки с портом не принимаются' };
  const host = u.hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (isIP(host) || !host.includes('.') || host === 'localhost' || /\.(localhost|internal|local|lan|home|corp)$/.test(host)) {
    return { ok: false, reason: 'Внутренний или нечитаемый адрес' };
  }
  const normalized = normalizeUrl(s);
  return { ok: true, url: normalized, hash: urlHash(normalized) };
}

// ---------- разбор карточки ----------
export type Parsed = {
  title: string;
  imageUrl: string | null;
  price: number | null;
  currency: string | null;
  /** true — данные с самой страницы/агента; false — только название, угаданное по адресу */
  real: boolean;
  /** true — для ссылки не поставлено задание агенту (очередь заполнена), хотя агент жив */
  notQueued?: boolean;
};

const httpsOrNull = (v: unknown): string | null => {
  if (typeof v !== 'string' || v.length > 2000) return null;
  try {
    const u = new URL(v);
    return u.protocol === 'https:' ? u.toString() : null;
  } catch {
    return null;
  }
};

/** Единый вид цены и валюты: целая цена 1…100 млн, валюта из четырёх; без понятной валюты цену не берём (корзину не определить). */
export function cleanPrice(price: unknown, currency: unknown, fallbackCurrency: string | null): { price: number | null; currency: string | null } {
  const p = typeof price === 'number' && Number.isFinite(price) ? Math.round(price) : null;
  if (p == null || p <= 0 || p > 100_000_000) return { price: null, currency: null };
  const cur = typeof currency === 'string' ? currency.trim().toUpperCase() : null;
  const c = cur && CURRENCIES.includes(cur) ? cur : fallbackCurrency;
  return c && CURRENCIES.includes(c) ? { price: p, currency: c } : { price: null, currency: null };
}

export function fromRelay(r: RelayResult, fallbackCurrency: string | null): Parsed {
  const pc = cleanPrice(r.price, r.currency, fallbackCurrency);
  return { title: clipText(r.title, 120), imageUrl: httpsOrNull(r.imageUrl), ...pc, real: true };
}

/**
 * Достаёт карточку по ссылке; null — не вышло совсем. Для магазинов, закрытых от нашего сервера (via 'url': Kaspi, Ozon…),
 * сеть не трогаем: берём кеш ретранслятора (24 ч), а если его нет и агент жив — ставим задание (оно пополнит кеш к повторному разбору),
 * в карточку пока идёт название из адреса. Остальные — тот же unfurlProduct, что у /unfurl (SSRF-защита внутри safeFetch).
 */
export async function fetchCard(deps: Deps, url: string, userId: string | null): Promise<Parsed | null> {
  const { db, now, fetchPage } = deps;
  const store = storeOf(url);
  if (store && store.via === 'url') {
    const cached = await getCache(db, url, now());
    if (cached) return fromRelay(cached, store.currency);
    let notQueued = false;
    if (userId && relayableUrl(url) && (await agentAlive(db, now()))) {
      // куратор ставит пачку целиком: лимит заданий у него выше, чем у обычного пользователя
      const id = await enqueue(db, url, now(), userId, CURATOR_JOB_LIMITS).catch(() => null);
      notQueued = !id;
    }
    const title = titleFromUrl(url);
    return title ? { title: clipText(title, 120), imageUrl: null, price: null, currency: null, real: false, ...(notQueued ? { notQueued } : {}) } : null;
  }
  try {
    const u = await unfurlProduct(url, fetchPage ?? safeFetchHtml);
    if (!u.title) return null;
    const real = u.source !== 'url';
    // у неизвестного магазина «название из адреса» — не разбор: мы ничего не прочитали
    if (!real && !store) return null;
    const pc = cleanPrice(u.price, u.currency, store?.currency ?? null);
    return { title: clipText(u.title, 120), imageUrl: httpsOrNull(u.imageUrl), ...pc, real };
  } catch {
    return null;
  }
}

const TIMEOUT = Symbol('timeout');

/** Параллельный разбор по n штук с общим дедлайном: не успевшие помечаются TIMEOUT (их задачи доработают сами, но результат нам уже не нужен). */
export async function pool<T, R>(items: T[], n: number, deadline: number, fn: (t: T) => Promise<R>): Promise<(R | typeof TIMEOUT)[]> {
  const out: (R | typeof TIMEOUT)[] = items.map(() => TIMEOUT);
  let next = 0;
  const worker = async () => {
    for (;;) {
      const i = next++;
      if (i >= items.length) return;
      const left = deadline - Date.now();
      if (left <= 0) return;
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        out[i] = await Promise.race([
          fn(items[i]),
          new Promise<typeof TIMEOUT>((r) => {
            timer = setTimeout(() => r(TIMEOUT), left);
          }),
        ]);
      } catch {
        out[i] = TIMEOUT;
      } finally {
        clearTimeout(timer);
      }
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(n, items.length)) }, worker));
  return out;
}
export { TIMEOUT };

// ---------- DTO ----------
const iso = (d: Date | null) => (d ? d.toISOString() : null);

/** Цена в тенге: тенге — как есть, другая валюта — по ориентировочному курсу (shared/stores.ts). */
export function priceKzt(price: number | null, currency: string | null): number | null {
  if (price == null) return null;
  return (currency ?? 'KZT') === 'KZT' ? price : convert(price, currency, 'KZT');
}

export function toPublic(r: CatalogRow, matched = 0): CatalogItem {
  return CatalogItem.parse({
    id: r.id, url: r.url, title: r.title, imageUrl: r.imageUrl, price: r.price, currency: r.currency,
    budgetBand: r.budgetBand, priceKzt: priceKzt(r.price, r.currency), store: r.store, tags: r.tags, matched, checkedAt: iso(r.checkedAt),
  });
}

export function toCurator(r: CatalogRow): CuratorItem {
  return CuratorItem.parse({
    id: r.id, url: r.url, title: r.title, imageUrl: r.imageUrl, price: r.price, currency: r.currency,
    budgetBand: r.budgetBand, store: r.store, tags: r.tags, checkedAt: iso(r.checkedAt),
    status: r.status, source: r.source === 'manual' ? 'manual' : 'parse', needsRecheck: r.needsRecheck, reports: r.reports,
    addedBy: r.addedBy, reviewedBy: r.reviewedBy, createdAt: r.createdAt.toISOString(),
  });
}

// ---------- пакетная загрузка ----------
/** Почему ссылка не загружена повторно; про отклонённую говорим прямо, чтобы куратор знал, где её вернуть. */
const dupReason = (status: string | undefined) =>
  status === 'rejected' ? 'Уже есть в каталоге, но отклонена — верните её на вкладке «Отклонённые»'
    : status === 'approved' ? 'Уже есть в каталоге (принята)'
    : 'Уже есть в каталоге';
type Candidate = { idx: number; url: string; hash: string };

/**
 * Пакет ссылок куратора → карточки pending. Шаги: проверка и нормализация → дедуп (внутри пачки и по базе) → лимит →
 * параллельный разбор (по 4, общий бюджет ≤ 8 с) → автотеги → одна вставка. Не успевшие ссылки сохраняются без данных
 * с пометкой «разобрать позже» (needsRecheck): клиент повторяет их через recheck.
 */
export async function importUrls(deps: Deps, userId: string, rawUrls: string[]): Promise<CatalogImportResult> {
  const { db, now } = deps;
  const started = Date.now();
  const lines = rawUrls.map((u) => String(u)).filter((u) => u.trim() !== '');
  const rows: CatalogImportRow[] = lines.map((url) => ({ url, result: 'invalid' as const }));

  // 1) проверка и дедуп внутри пачки
  const seen = new Map<string, number>();
  const fresh: Candidate[] = [];
  lines.forEach((raw, idx) => {
    const c = checkCatalogUrl(raw);
    if (!c.ok) {
      rows[idx] = { url: raw, result: 'invalid', reason: c.reason };
    } else if (seen.has(c.hash)) {
      rows[idx] = { url: raw, result: 'duplicate', reason: 'Повтор в этом списке' };
    } else {
      seen.set(c.hash, idx);
      fresh.push({ idx, url: c.url, hash: c.hash });
    }
  });

  // 2) дедуп по базе
  const existing = fresh.length ? await db.select().from(catalogItems).where(inArray(catalogItems.urlHash, fresh.map((f) => f.hash))) : [];
  const byHash = new Map(existing.map((e) => [e.urlHash, e]));
  const todo = fresh.filter((f) => {
    const e = byHash.get(f.hash);
    if (e) rows[f.idx] = { url: lines[f.idx], result: 'duplicate', reason: dupReason(e.status), item: toCurator(e) };
    return !e;
  });

  // 3) лимит: единица на каждую ссылку, которую реально будем разбирать
  if (todo.length) await rateLimit(db, `catalog-import:${userId}`, IMPORT_PER_HOUR, 3600, now(), todo.length);

  // 4) разбор. Если ИИ включён — оставляем ему кусок бюджета на автотеги.
  const aiOn = !!deps.ai && deps.env.AI_MODELS.length > 0;
  const budgetEnd = started + catalogTuning.budgetMs;
  const parseEnd = aiOn ? budgetEnd - catalogTuning.aiShareMs : budgetEnd - 300;
  const parsed = await pool(todo, catalogTuning.concurrency, parseEnd, (c) => fetchCard(deps, c.url, userId));

  // 5) автотеги по тем, у кого есть название
  const withTitle = todo.map((_, i) => i).filter((i) => parsed[i] !== TIMEOUT && parsed[i] !== null);
  const suggestions = await suggestTags(deps, userId, withTitle.map((i) => (parsed[i] as Parsed).title), budgetEnd);
  const tagOf = new Map(withTitle.map((i, n) => [i, suggestions[n]]));

  // 6) вставка одним запросом; параллельный куратор мог добавить ту же ссылку — тогда строка не вернётся (duplicate)
  const at = now();
  type Draft = { cand: Candidate; row: typeof catalogItems.$inferInsert; reason?: string; later: boolean; src?: TagSource };
  const drafts: Draft[] = [];
  todo.forEach((cand, i) => {
    const p = parsed[i];
    if (p === null) {
      rows[cand.idx] = { url: lines[cand.idx], result: 'invalid', reason: 'Не удалось разобрать ссылку — проверьте адрес или добавьте позже' };
      return;
    }
    const store = storeOf(cand.url)?.id ?? null;
    // +1 мс на ссылку: очередь куратора показывает карточки в том порядке, в каком вставлен столбик
    const base = { url: cand.url, urlHash: cand.hash, store, addedBy: userId, createdAt: new Date(at.getTime() + cand.idx), status: 'pending' as const, source: 'parse' as const };
    if (p === TIMEOUT) {
      drafts.push({ cand, later: true, reason: 'Не успели разобрать за отведённое время — повторите разбор', row: { ...base, needsRecheck: true } });
      return;
    }
    const sug = tagOf.get(i)!;
    drafts.push({
      cand, later: !p.real, src: sug.source,
      reason: p.real ? undefined : p.notQueued
        ? 'Очередь заданий агенту заполнена, для этой ссылки задание не поставлено: есть только название из адреса — повторите разбор позже'
        : 'Магазин не отдал страницу: есть только название из адреса, цены и фото нет — повторите разбор позже',
      row: {
        ...base, title: p.title, imageUrl: p.imageUrl, price: p.price, currency: p.currency, budgetBand: budgetBand(p.price, p.currency),
        tags: sug.tags, needsRecheck: !p.real, checkedAt: p.real ? at : null,
      },
    });
  });
  const inserted = drafts.length
    ? await db.insert(catalogItems).values(drafts.map((d) => d.row)).onConflictDoNothing({ target: catalogItems.urlHash }).returning()
    : [];
  const insertedByHash = new Map(inserted.map((r) => [r.urlHash, r]));
  for (const d of drafts) {
    const r = insertedByHash.get(d.cand.hash);
    if (!r) {
      const [e] = await db.select().from(catalogItems).where(eq(catalogItems.urlHash, d.cand.hash));
      rows[d.cand.idx] = { url: lines[d.cand.idx], result: 'duplicate', reason: dupReason(e?.status), ...(e ? { item: toCurator(e) } : {}) };
      continue;
    }
    rows[d.cand.idx] = {
      url: lines[d.cand.idx], result: d.later ? 'later' : 'created', ...(d.reason ? { reason: d.reason } : {}),
      item: toCurator(r), ...(d.src ? { tagSource: d.src } : {}),
    };
  }
  const counts = { created: 0, duplicate: 0, invalid: 0, later: 0 };
  for (const r of rows) counts[r.result]++;
  return { rows, counts };
}

// ---------- повторный разбор ----------
/** Обновляет карточку по свежему разбору. refreshed — получили настоящие данные (а не только название из адреса). */
export async function recheckRow(deps: Deps, userId: string, row: CatalogRow): Promise<{ row: CatalogRow; refreshed: boolean }> {
  const p = await fetchCard(deps, row.url, userId);
  if (!p) return { row, refreshed: false };
  const patch: Partial<typeof catalogItems.$inferInsert> = {};
  if (!row.title) patch.title = p.title;
  if (!p.real) {
    if (!Object.keys(patch).length) return { row, refreshed: false };
    const [u] = await updateRow(deps.db, row.id, patch);
    return { row: u ?? row, refreshed: false };
  }
  if (!row.imageUrl && p.imageUrl) patch.imageUrl = p.imageUrl;
  if (p.price != null) {
    patch.price = p.price;
    patch.currency = p.currency;
    patch.budgetBand = budgetBand(p.price, p.currency);
  }
  patch.checkedAt = deps.now();
  patch.needsRecheck = false;
  const [u] = await updateRow(deps.db, row.id, patch);
  return { row: u ?? row, refreshed: true };
}

const updateRow = (db: DB, id: string, set: Partial<typeof catalogItems.$inferInsert>) => db.update(catalogItems).set(set).where(and(eq(catalogItems.id, id))).returning();
