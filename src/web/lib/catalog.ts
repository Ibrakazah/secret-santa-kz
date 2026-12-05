// Запросы и вспомогательные функции каталога подарков (публичная выдача и очередь куратора).
import { useInfiniteQuery } from '@tanstack/react-query';
import type { CatalogItem, CatalogPage, CatalogQueuePage, CuratorItem } from '../../shared/api';
import { BUDGET_BANDS, type BudgetBandId } from '../../shared/catalog';
import { CATEGORIES, isBanned } from '../../shared/gifts';
import { convert } from '../../shared/stores';
import { api } from './api';

import { locale } from '../i18n';
const INTERESTS_FOR_MIX = CATEGORIES.map((c) => c.id);

/** Корзины, которые покрывают бюджет группы: все, что целиком укладываются, плюс та, в которую бюджет попал. Точный отсев по цене — на клиенте (fitsBudget). */
export function bandsFor(budget: number, currency: string): BudgetBandId[] {
  if (!budget) return [];
  const kzt = currency === 'KZT' ? budget : convert(budget, currency, 'KZT');
  if (kzt == null) return [];
  return BUDGET_BANDS.filter((b) => b.min < kzt).map((b) => b.id);
}

/** Цена карточки не выше бюджета группы; цена неизвестна — не отсеиваем (на карточке будет «цена не указана»). */
export function fitsBudget(it: Pick<CatalogItem, 'price' | 'currency'>, budget: number, currency: string): boolean {
  if (!budget || it.price == null) return true;
  const cur = it.currency ?? 'KZT';
  const v = cur === currency ? it.price : convert(it.price, cur, currency);
  return v == null ? true : v <= budget;
}

/** Выкидываем карточки, название которых попадает под «что не дарить». */
export const notBanned = (it: Pick<CatalogItem, 'title'>, dontGift?: string) => !dontGift || !isBanned(it.title, dontGift);

export function useCatalogFeed(opts: { tags: string[]; budget?: number; currency?: string; limit?: number; enabled?: boolean }) {
  const { tags, budget = 0, currency = 'KZT', limit = 12, enabled = true } = opts;
  const bands = bandsFor(budget, currency);
  const key = [...tags].sort().join(',');
  return useInfiniteQuery({
    queryKey: ['catalog', key, bands.join(','), limit],
    enabled,
    initialPageParam: '',
    staleTime: 60_000,
    retry: 1,
    queryFn: ({ pageParam }) => {
      const qs = new URLSearchParams({ limit: String(limit) });
      if (tags.length) qs.set('tags', tags.join(','));
      if (bands.length) qs.set('budget', bands.join(','));
      if (pageParam) qs.set('cursor', pageParam);
      return api<CatalogPage>(`/catalog?${qs}`);
    },
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
}

// ---------- показ товаров: названия и разнообразие первой выдачи ----------

/** Название для карточки: без артикулов («… 12345678_abc»), без двойных пробелов, с заглавной буквы. */
export function cleanTitle(title: string): string {
  const t = title.replace(/\s[\d_]{6,}\S*/g, '').replace(/\s+/g, ' ').trim();
  return t ? t.charAt(0).toLocaleUpperCase(locale()) + t.slice(1) : title;
}

/** Типы товаров: два френч-пресса или две кружки подряд — это «одно и то же» для витрины. Порядок важен: конкретное выше общего. */
const KIND_RULES: [RegExp, string][] = [
  [/френч|french|пресс/i, 'press'],
  [/кофемолк/i, 'grinder'],
  [/кофемашин|кофеварк|гейзер|турк|джезв/i, 'brewer'],
  [/термокружк|термос|бутылк/i, 'thermos'],
  [/кружк|чашк|стакан/i, 'mug'],
  [/чайник|заварник|чайн\S* (набор|пара)/i, 'teapot'],
  [/наушник|airpods|buds/i, 'headphones'],
  [/колонк|саундбар/i, 'speaker'],
  [/пауэрбанк|powerbank|power bank/i, 'powerbank'],
  [/часы|браслет/i, 'watch'],
  [/книг|роман|сборник/i, 'book'],
  [/блокнот|ежедневник|скетчбук/i, 'notebook'],
  [/плед|одеял/i, 'blanket'],
  [/свеч/i, 'candle'],
  [/ламп|светильник|ночник/i, 'lamp'],
  [/пазл/i, 'puzzle'],
  [/настольн\S* игр|настолк/i, 'boardgame'],
  [/рюкзак|сумк/i, 'bag'],
  [/шоколад|конфет/i, 'chocolate'],
  [/носк/i, 'socks'],
  [/шарф/i, 'scarf'],
  [/рамк|фотоальбом/i, 'frame'],
];

/** Подкатегория товара по названию; без совпадения — первое слово (основа до 6 букв). */
export function kindKey(title: string): string {
  for (const [re, key] of KIND_RULES) if (re.test(title)) return key;
  const w = title.toLowerCase().replace(/[^\p{L}\d\s-]/gu, ' ').split(/\s+/).find((x) => x.length > 2);
  return `w:${(w ?? title).slice(0, 6)}`;
}

const KIDS_RE = /детск|для детей|малыш|ребён|ребен|дошкольн|школьник/i;

/** Детский товар: по тегу «child» или по названию. Взрослому профилю такое не показываем. */
export function isKidsItem(it: Pick<CatalogItem, 'title' | 'tags'>): boolean {
  return it.tags.includes('child') || KIDS_RE.test(it.title);
}

const INTEREST_IDS = new Set<string>(INTERESTS_FOR_MIX);

/**
 * Первые `n` карточек выбираем так, чтобы не было двух товаров одной подкатегории и соседние шли из разных интересов;
 * остальные — в исходном порядке (сервер уже отсортировал по числу совпавших тегов и свежести).
 */
export function diversify<T extends Pick<CatalogItem, 'title' | 'tags'>>(items: T[], n = 6): T[] {
  const rest = items.slice();
  const picked: T[] = [];
  const seenKinds = new Set<string>();
  const primary = (it: T) => it.tags.find((t) => INTEREST_IDS.has(t)) ?? '';
  while (picked.length < n && rest.length) {
    const last = picked.length ? primary(picked[picked.length - 1]) : null;
    const fresh = rest.filter((it) => !seenKinds.has(kindKey(it.title)));
    if (!fresh.length) break;
    const next = fresh.find((it) => last === null || !last || primary(it) !== last) ?? fresh[0];
    picked.push(next);
    seenKinds.add(kindKey(next.title));
    rest.splice(rest.indexOf(next), 1);
  }
  return [...picked, ...rest];
}

/**
 * Список карточек для показа: без жалоб, не детское (если не просили ребёнка), по бюджету и «не дарить».
 * Разнообразие применяем только к первой странице: подгрузка следующих не перетасовывает уже показанное.
 */
export function buildFeed(pages: CatalogPage[] | undefined, o: { tags: string[]; budget: number; currency: string; dontGift?: string; gone?: Set<string> }): CatalogItem[] {
  const kids = o.tags.includes('child');
  const ok = (i: CatalogItem) => !o.gone?.has(i.id) && fitsBudget(i, o.budget, o.currency) && notBanned(i, o.dontGift) && (kids || !isKidsItem(i));
  const seen = new Set<string>();
  const list = (items: CatalogItem[]) => items.filter((i) => ok(i) && !seen.has(i.id) && !!seen.add(i.id));
  const first = pages?.[0] ? diversify(list(pages[0].items)) : [];
  return [...first, ...(pages ?? []).slice(1).flatMap((p) => list(p.items))];
}

export const QUEUE_KEY = ['catalog', 'queue'] as const;
export type QueueView = 'pending' | 'approved' | 'rejected';
/** Ключ кеша очереди для одного статуса (префикс QUEUE_KEY инвалидирует все сразу). */
export const queueKey = (view: QueueView) => [...QUEUE_KEY, view] as const;
export const QUEUE_PAGE = 50;

export function useCuratorQueue(enabled: boolean, view: QueueView = 'pending') {
  return useInfiniteQuery({
    queryKey: queueKey(view),
    enabled,
    initialPageParam: '',
    retry: false,
    staleTime: Infinity,
    refetchOnWindowFocus: false,
    queryFn: ({ pageParam }) => {
      const qs = new URLSearchParams({ status: view, limit: String(QUEUE_PAGE) });
      if (pageParam) qs.set('cursor', pageParam);
      return api<CatalogQueuePage>(`/catalog/queue?${qs}`);
    },
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
}

export type QueueData = { pages: CatalogQueuePage[]; pageParams: unknown[] };

/** Применяет функцию к каждой странице очереди (оптимистичные правки кеша). */
export const mapQueue = (d: QueueData | undefined, f: (p: CatalogQueuePage) => CatalogQueuePage): QueueData | undefined =>
  d ? { ...d, pages: d.pages.map(f) } : d;

export const itemsOf = (d: QueueData | undefined): CuratorItem[] => d?.pages.flatMap((p) => p.items) ?? [];
