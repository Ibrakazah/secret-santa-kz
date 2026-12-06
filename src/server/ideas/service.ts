// Идеи подарков: пул из таблицы gift_ideas (зеркало внешней базы), запасной вариант — встроенный список; подсказки по ответам опросника.
import { eq, sql } from 'drizzle-orm';
import type { DB } from '../db/index.js';
import { giftIdeas } from '../db/schema.js';
import { HttpError, type Deps } from '../http.js';
import { safeFetch } from '../routes/unfurl.js';
import { suggestIdeas } from '../../shared/ideaTemplates.js';
import { cleanInterestDetails } from '../../shared/quiz.js';
import { IDEAS_SOURCE_DEFAULT, IMPORT_STATUSES, isAppInterest, parseIdeasSource, poolFromIdeas, type IdeaRow } from '../../shared/ideaSource.js';
import { isInappropriateIdea } from '../../shared/gifts.js';
import type { IdeasSyncResult, SuggestInput, SuggestResult } from '../../shared/api.js';

export const SOURCE_NAME = 'santa-ideas';

export async function loadIdeaRows(db: DB): Promise<IdeaRow[]> {
  return db.select().from(giftIdeas);
}

/** Подборка по интересам и ответам: идеи из базы (если она не пуста), иначе встроенные. Без ИИ. */
export async function suggestForRequest(db: DB, input: Omit<SuggestInput, 'kind' | 'limit' | 'dontGift' | 'budget'> & Partial<Pick<SuggestInput, 'kind' | 'limit' | 'dontGift' | 'budget'>>): Promise<SuggestResult> {
  const { pool, source } = poolFromIdeas(await loadIdeaRows(db));
  const details = cleanInterestDetails(input.interestDetails ?? {});
  const ideas = suggestIdeas({
    interests: input.interests,
    details,
    budget: input.budget ?? 0,
    currency: 'KZT',
    dontGift: input.dontGift ?? '',
    kind: input.kind ?? 'any',
    limit: input.limit ?? 12,
    pool,
  });
  return { ideas, source };
}

const defaultFetch = async (url: string) => {
  const host = new URL(url).hostname;
  const { body } = await safeFetch(url, { accept: 'application/json', maxBytes: 2_000_000, onlyHost: host });
  return new TextDecoder().decode(body);
};

/** Адрес источника: только https (http — для localhost в разработке). */
export function ideasSourceUrl(deps: Pick<Deps, 'env'>) {
  const raw = deps.env.IDEAS_SOURCE_URL || IDEAS_SOURCE_DEFAULT;
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    throw new HttpError(500, 'internal', 'IDEAS_SOURCE_URL задан некорректно');
  }
  if (u.protocol !== 'https:') throw new HttpError(500, 'internal', 'IDEAS_SOURCE_URL должен быть https');
  return u.toString();
}

/**
 * Зеркалим внешнюю базу в gift_ideas: new/keep импортируем, остальное пропускаем, неуместное для Санты не берём.
 * Идемпотентно по id (повторный запуск ничего не меняет); исчезнувшее из источника удаляется. Пустой ответ источника таблицу не стирает.
 */
export async function syncIdeas(deps: Pick<Deps, 'db' | 'env' | 'now' | 'fetchIdeasSource'>): Promise<IdeasSyncResult> {
  const url = ideasSourceUrl(deps);
  let raw: string;
  try {
    raw = await (deps.fetchIdeasSource ?? defaultFetch)(url);
  } catch (e) {
    const reason = e instanceof Error ? e.message : String(e);
    throw new HttpError(502, 'internal', `Не удалось получить базу идей: ${reason.slice(0, 120)}`);
  }
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    throw new HttpError(502, 'internal', 'Источник идей вернул не JSON');
  }
  const parsed = parseIdeasSource(json);
  if (!parsed.ideas.length) throw new HttpError(502, 'internal', 'В источнике нет ни одной идеи — таблица не тронута');

  const skipped = { status: 0, inappropriate: 0, invalid: parsed.invalid };
  const keep = parsed.ideas.filter((i) => {
    if (!(IMPORT_STATUSES as readonly string[]).includes(i.status)) return skipped.status++, false;
    if (isInappropriateIdea(i.title, i.why, i.q)) return skipped.inappropriate++, false;
    return true;
  });
  const now = deps.now();
  const counts = { imported: 0, updated: 0, removed: 0 };
  let total = 0;
  await deps.db.transaction(async (tx) => {
    const existing = new Map((await tx.select().from(giftIdeas)).map((r) => [r.id, r]));
    for (const i of keep) {
      const row = { id: i.id, cat: i.cat, title: i.title, why: i.why, min: i.min, max: i.max, q: i.q, kind: i.kind, status: i.status, source: SOURCE_NAME, ord: i.ord };
      const old = existing.get(i.id);
      if (!old) {
        await tx.insert(giftIdeas).values({ ...row, updatedAt: now });
        counts.imported++;
      } else if ((Object.keys(row) as (keyof typeof row)[]).some((k) => old[k] !== row[k])) {
        await tx.update(giftIdeas).set({ ...row, updatedAt: now }).where(eq(giftIdeas.id, i.id));
        counts.updated++;
      }
    }
    const keepIds = new Set(keep.map((i) => i.id));
    for (const [id, r] of existing) {
      if (r.source === SOURCE_NAME && !keepIds.has(id)) {
        await tx.delete(giftIdeas).where(eq(giftIdeas.id, id));
        counts.removed++;
      }
    }
    const [{ n }] = await tx.select({ n: sql<number>`count(*)::int` }).from(giftIdeas);
    total = Number(n);
  });
  const unknownCategories = [...new Set(keep.map((i) => i.cat).filter((c) => !isAppInterest(c)))].sort();
  return { rev: parsed.rev, fetched: parsed.ideas.length + parsed.invalid, ...counts, skipped, total, unknownCategories };
}
