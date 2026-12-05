// Автозаполнение вишлистов ботов для демо: 2–3 желания из каталога (с фото и ценой), а если каталог пуст — из общих идей.
import type { CatalogItem, CatalogPage, Wishlist } from '../../shared/api';
import { recommend } from '../../shared/gifts';
import { api } from '../lib/api';
import { fitsBudget } from '../lib/catalog';

import { t } from '../i18n';
export const botQs = (botId: string) => `asBot=${encodeURIComponent(botId)}`;

const DONT = [t('сладкое'), t('парфюм'), t('свечи'), t('кружки'), t('носки'), t('игрушки')];
const SIZES = [t('Одежда M, обувь 41'), t('Одежда S, обувь 37'), t('Одежда L, обувь 43'), t('Одежда XS, обувь 36'), t('Одежда XL, обувь 44'), t('Одежда M, обувь 39')];

const shuffle = <T,>(a: T[]): T[] => {
  const r = [...a];
  for (let i = r.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [r[i], r[j]] = [r[j], r[i]];
  }
  return r;
};

/** Один запрос каталога на всё демо: карточки, которые влезают в бюджет группы (в тенге). */
export async function loadPool(budget: number): Promise<CatalogItem[]> {
  try {
    const page = await api<CatalogPage>('/catalog?limit=60');
    return page.items.filter((i) => fitsBudget(i, budget, 'KZT'));
  } catch {
    return [];
  }
}

type Draft = { title: string; comment?: string | null; url?: string | null; imageUrl?: string | null; price?: number | null; currency?: string | null };

/** Желания для бота: берём из пула, не повторяя уже занятые адреса и названия. */
export function pickWishes(pool: CatalogItem[], budget: number, count: number, taken: Set<string> = new Set()): Draft[] {
  const fromCatalog: Draft[] = shuffle(pool)
    .filter((i) => !taken.has(i.url) && !taken.has(i.title))
    .map((i) => ({ title: i.title.slice(0, 120), url: i.url, imageUrl: i.imageUrl, price: i.price, currency: i.currency }));
  const out = fromCatalog.slice(0, count);
  if (out.length < count) {
    const ideas = shuffle(recommend({ interests: [], budget, currency: 'KZT', limit: 12 })).filter((r) => !taken.has(r.title));
    for (const r of ideas) {
      if (out.length >= count) break;
      out.push({ title: r.title, comment: r.why, price: r.priceMax, currency: 'KZT' });
    }
  }
  return out;
}

export async function addWishes(groupId: string, botId: string, drafts: Draft[]) {
  for (const d of drafts) await api(`/groups/${groupId}/wishlist/items?${botQs(botId)}`, { body: d });
}

/** Заполняет бота: 2–3 желания, «не дарить» и размеры (если ещё пусты). Возвращает, сколько желаний добавлено. */
export async function fillBot(groupId: string, botId: string, budget: number, pool: CatalogItem[], opts: { meta?: boolean } = {}): Promise<number> {
  const cur = await api<Wishlist>(`/groups/${groupId}/wishlist?${botQs(botId)}`);
  const taken = new Set(cur.items.flatMap((i) => [i.url ?? '', i.title]));
  const drafts = pickWishes(pool, budget, 2 + Math.floor(Math.random() * 2), taken);
  await addWishes(groupId, botId, drafts);
  if (opts.meta !== false && !cur.dontGift && !cur.sizes) {
    await api(`/groups/${groupId}/wishlist/meta?${botQs(botId)}`, {
      method: 'PUT',
      body: { dontGift: shuffle(DONT).slice(0, 2).join(', '), sizes: shuffle(SIZES)[0] },
    });
  }
  return drafts.length;
}
