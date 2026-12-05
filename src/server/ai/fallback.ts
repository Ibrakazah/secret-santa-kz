// Подборка без модели: когда ключа нет, лимит исчерпан или модель ответила мусором.
import type { GiftIdea, Wishlist } from '../../shared/api.js';
import { CATEGORIES, recommend } from '../../shared/gifts.js';
import { applyGuardrails } from './ideas.js';

// Цены — доли бюджета, чтобы подборка подходила под любой бюджет и валюту.
const POOL: { title: string; why: string; min: number; max: number; q: string }[] = [
  { title: 'Набор хорошего чая или кофе', why: 'Тёплый подарок, который точно пригодится зимними вечерами.', min: 0.3, max: 0.7, q: 'подарочный набор чая' },
  { title: 'Уютный плед', why: 'Плед дарит ощущение заботы и подходит почти всем.', min: 0.5, max: 1, q: 'плед флисовый' },
  { title: 'Настольная игра для компании', why: 'Повод собраться вместе после праздников.', min: 0.5, max: 1, q: 'настольная игра для компании' },
  { title: 'Ароматическая свеча', why: 'Создаёт праздничную атмосферу дома.', min: 0.2, max: 0.5, q: 'ароматическая свеча' },
  { title: 'Книга по интересам получателя', why: 'Если в вишлисте есть хобби — книга по нему попадёт в цель.', min: 0.3, max: 0.6, q: 'книга подарок' },
  { title: 'Сертификат на впечатление', why: 'Мастер-класс или каток — подарок-эмоция вместо вещи.', min: 0.6, max: 1, q: 'подарочный сертификат мастер-класс' },
  { title: 'Термокружка', why: 'Практичный подарок для тех, кто много в дороге.', min: 0.3, max: 0.6, q: 'термокружка' },
  { title: 'Набор сладостей ручной работы', why: 'Вкусно, празднично и без риска не угадать с размером.', min: 0.2, max: 0.5, q: 'подарочный набор сладостей' },
];

// Основы слов для сопоставления вишлиста с категориями каталога («гитару» ~ «гитара»). Общие слова не считаем.
const STOP = new Set(['подар', 'набор', 'серти', 'для_', 'which', 'очень', 'любой', 'хочу_', 'можно', 'новый', 'новая', 'лучше', 'масте', 'класс', 'компа', 'домой', 'карто']);
const stems = (text: string) =>
  new Set(
    text
      .toLowerCase()
      .split(/[^a-zа-яёәғқңөұүһі]+/i)
      .filter((w) => w.length >= 5)
      .map((w) => w.slice(0, 5))
      .filter((w) => !STOP.has(w)),
  );
const CAT_STEMS = CATEGORIES.map((c) => ({ id: c.id, stems: stems([c.title, ...c.gifts.map((g) => `${g.title} ${g.q}`)].join(' ')) }));

/** Категории каталога, на которые похож вишлист, плюс интересы из опросника. */
export function interestsOf(w: Pick<Wishlist, 'items' | 'interestDetails'>): string[] {
  const out = new Set(Object.keys(w.interestDetails ?? {}));
  const mine = [...stems(w.items.map((i) => `${i.title} ${i.comment ?? ''}`).join(' '))];
  // берём только самые похожие категории: одно случайное совпадение не должно перебивать явное
  const scored = CAT_STEMS.map((c) => ({ id: c.id, n: mine.filter((s) => c.stems.has(s)).length })).filter((c) => c.n > 0);
  const top = Math.max(0, ...scored.map((c) => c.n));
  for (const c of scored) if (c.n === top) out.add(c.id);
  return [...out];
}

/**
 * Подборка без модели. Если по вишлисту или опроснику понятны интересы — идеи из каталога этих категорий под бюджет
 * (как у второй команды: подбор по интересам и бюджету), остальное добирается универсальными подарками.
 * Без интересов — универсальные подарки: раньше это была единственная ветка, и жюри видело плед и свечу при любом вишлисте.
 */
export function fallbackIdeas(budget: number, currency: string, dontGift: string, wishlist?: Pick<Wishlist, 'items' | 'interestDetails'>): GiftIdea[] {
  const interests = wishlist ? interestsOf(wishlist) : [];
  const picked: GiftIdea[] = interests.length
    ? recommend({ interests, budget, currency, dontGift, limit: 3, perCategory: 2, details: wishlist?.interestDetails as Record<string, Record<string, string | string[]>> })
        .filter((r) => r.match)
        .map((r) => ({ title: r.title, why: r.why, priceMin: r.priceMin, priceMax: r.priceMax, searchQuery: r.q }))
    : [];
  return [...picked, ...universal(budget, dontGift)].filter((x, i, a) => a.findIndex((y) => y.title === x.title) === i).slice(0, 4);
}

function universal(budget: number, dontGift: string): GiftIdea[] {
  const b = budget > 0 ? budget : 10000;
  const ideas = POOL.map((p) => ({
    title: p.title,
    why: p.why,
    priceMin: Math.round((b * p.min) / 100) * 100,
    priceMax: Math.round((b * p.max) / 100) * 100,
    searchQuery: p.q,
  }));
  return applyGuardrails(ideas, budget, dontGift).slice(0, 4);
}
