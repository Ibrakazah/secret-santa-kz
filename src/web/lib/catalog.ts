// Запросы и вспомогательные функции каталога подарков (публичная выдача и очередь куратора).
import { useInfiniteQuery } from '@tanstack/react-query';
import type { CatalogItem, CatalogPage, CatalogQueuePage, CuratorItem } from '../../shared/api';
import { BUDGET_BANDS, type BudgetBandId } from '../../shared/catalog';
import { isBanned } from '../../shared/gifts';
import { convert } from '../../shared/stores';
import { api } from './api';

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
