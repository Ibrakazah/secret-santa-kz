import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { SuggestResult } from '../../shared/api';
import type { GiftKind } from '../../shared/gifts';
import { suggestIdeas, type SuggestedIdea } from '../../shared/ideaTemplates';
import type { InterestDetails } from '../../shared/quiz';
import { convert } from '../../shared/stores';
import { api } from '../lib/api';

/** Бюджет группы → тенге (на сервер идёт только тенге). */
const budgetKzt = (budget: number, currency: string): number => {
  if (!budget) return 0;
  if (currency === 'KZT') return budget;
  return Math.round(convert(budget, currency, 'KZT') ?? 0);
};

/**
 * Идеи по ответам опросника. Спрашиваем сервер (POST /api/ideas: шаблоны + база gift_ideas), а пока он не ответил или недоступен,
 * считаем то же самое на месте из общего кода — подборка не пропадает и не прыгает.
 */
export function useIdeaSuggestions(o: {
  interests: string[];
  details: InterestDetails;
  budget: number;
  currency: string;
  dontGift?: string;
  kind?: GiftKind | 'any';
  limit?: number;
  enabled?: boolean;
}): { ideas: SuggestedIdea[]; pending: boolean; source: SuggestResult['source'] | 'local' } {
  const { interests, details, currency, dontGift = '', kind = 'any', limit = 12, enabled = true } = o;
  const budget = budgetKzt(o.budget, currency);
  const key = JSON.stringify([interests, details, budget, dontGift, kind, limit]);
  const local = useMemo(
    () => suggestIdeas({ interests, details, budget, currency: 'KZT', dontGift, kind, limit }),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- зависимость по сериализованному key: объекты приходят новыми на каждый рендер
    [key],
  );
  const q = useQuery({
    queryKey: ['suggest', key],
    enabled,
    staleTime: 60_000,
    retry: 0,
    queryFn: () => api<SuggestResult>('/ideas', { body: { interests, interestDetails: details, budget, dontGift, kind, limit } }),
  });
  const ideas = q.data?.ideas.length ? q.data.ideas : local;
  return { ideas, pending: q.isPending && enabled, source: q.data?.source ?? 'local' };
}
