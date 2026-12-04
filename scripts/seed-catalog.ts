// Начальная заливка каталога подарков: scripts/demo-urls.json → карточки approved с автотегами.
//   DATABASE_URL=<прод> npm run seed:catalog            (переменную задавать только на время команды, в репозиторий не писать)
//   npm run seed:catalog                                (без DATABASE_URL — локальная pglite:.data/db)
// Источник карточки: product_cache (прогретый ретранслятором, любого возраста) → иначе тот же парсер, что у /unfurl.
// Идемпотентно: повторный запуск не трогает существующие карточки (уникальный url_hash) и ничего не перезаписывает.
// Теги — словарь keywordTags по названию и заметке из demo-urls.json (запасной путь без ИИ); без тегов карточка остаётся pending.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { eq } from 'drizzle-orm';
import { createDb } from '../src/server/db/index.js';
import { catalogItems, productCache } from '../src/server/db/schema.js';
import { RelayResult, normalizeUrl, urlHash } from '../src/server/market/relay.js';
import { checkCatalogUrl, fetchCard, fromRelay, type Parsed } from '../src/server/catalog/service.js';
import type { Deps } from '../src/server/http.js';
import { budgetBand, keywordTags, parseTags, tagsReadyToPublish } from '../src/shared/catalog.js';
import { storeOf } from '../src/shared/stores.js';

const file = process.argv[2] ?? fileURLToPath(new URL('./demo-urls.json', import.meta.url));
const list: { url: string; store?: string; note?: string }[] = JSON.parse(readFileSync(file, 'utf8'));
console.log(`Читаю ${file}: ссылок — ${list.length} (файл читается заново при каждом запуске)`);
const dbUrl = process.env.DATABASE_URL ?? 'pglite:.data/db';
const db = await createDb(dbUrl, { migrate: dbUrl.startsWith('pglite:') });
const deps = { db, now: () => new Date(), env: { AUTH_MODE: 'mock', AI_MODELS: [] }, ai: null } as unknown as Deps;

let added = 0, existed = 0, pending = 0, failed = 0;
for (const it of list) {
  const c = checkCatalogUrl(it.url);
  if (!c.ok) {
    console.warn(`пропуск ${it.url}: ${c.reason}`);
    failed++;
    continue;
  }
  const [have] = await db.select({ id: catalogItems.id }).from(catalogItems).where(eq(catalogItems.urlHash, c.hash));
  if (have) {
    existed++;
    continue;
  }
  const store = storeOf(c.url);
  let card: Parsed | null = null;
  const [cached] = await db.select({ result: productCache.result }).from(productCache).where(eq(productCache.urlHash, urlHash(normalizeUrl(c.url))));
  const r = cached ? RelayResult.safeParse(cached.result) : null;
  if (r?.success) card = fromRelay(r.data, store?.currency ?? null);
  else card = await fetchCard(deps, c.url, null);
  if (!card) {
    console.warn(`не удалось разобрать ${it.url}`);
    failed++;
    continue;
  }
  const tags = parseTags(keywordTags(`${card.title} ${it.note ?? ''}`)).tags;
  const ok = card.real && tagsReadyToPublish(tags);
  await db
    .insert(catalogItems)
    .values({
      url: c.url, urlHash: c.hash, title: card.title, imageUrl: card.imageUrl, price: card.price, currency: card.currency,
      budgetBand: budgetBand(card.price, card.currency), store: store?.id ?? null, tags,
      status: ok ? 'approved' : 'pending', source: 'parse', needsRecheck: !card.real, checkedAt: card.real ? new Date() : null,
    })
    .onConflictDoNothing({ target: catalogItems.urlHash });
  if (ok) added++;
  else {
    pending++;
    console.warn(`${it.url}: ${card.real ? 'нет тегов' : 'только название из адреса'} — карточка ушла в очередь куратора (pending)`);
  }
}
console.log(`Каталог: добавлено approved — ${added}, в очередь (pending) — ${pending}, уже были — ${existed}, не разобрано — ${failed}`);
process.exit(0);
