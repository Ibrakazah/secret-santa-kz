import { describe, it, expect } from 'vitest';
import { CATEGORIES, matchCategories, mergeList, priceIn, recommend } from '../src/shared/gifts';

describe('каталог подарков', () => {
  it('у всех идей уникальные id и вменяемые цены', () => {
    const all = CATEGORIES.flatMap((c) => c.gifts);
    expect(new Set(all.map((g) => g.id)).size).toBe(all.length);
    expect(all.length).toBeGreaterThanOrEqual(60);
    for (const g of all) expect(g.min > 0 && g.min <= g.max, g.id).toBe(true);
  });

  it('подбор: интересы первыми, всё в бюджете, без «не дарить», не больше 3 подряд из категории', () => {
    const r = recommend({ interests: ['coffee', 'books'], budget: 10000, currency: 'KZT', dontGift: 'чай', limit: 8 });
    expect(r.length).toBeGreaterThan(0);
    expect(r.every((x) => x.priceMin <= 10000 && x.priceMax <= 10000)).toBe(true);
    expect(r.some((x) => /чай|чайн/i.test(x.title))).toBe(false);
    const firstNonMatch = r.findIndex((x) => !x.match);
    if (firstNonMatch >= 0) expect(r.slice(firstNonMatch).every((x) => !x.match)).toBe(true);
    const byCat = new Map<string, number>();
    for (const x of r) byCat.set(x.category.id, (byCat.get(x.category.id) ?? 0) + 1);
    expect(Math.max(...byCat.values())).toBeLessThanOrEqual(3);
  });

  it('впечатления отдельно от вещей; валюты пересчитываются', () => {
    expect(recommend({ interests: [], budget: 0, currency: 'KZT', kind: 'experience', limit: 50 }).every((x) => x.kind === 'experience')).toBe(true);
    expect(priceIn(10000, 'USD')).toBe(20);
    const usd = recommend({ interests: ['music'], budget: 50, currency: 'USD' });
    expect(usd.every((x) => x.priceMax <= 50)).toBe(true);
  });

  it('интересы угадываются по вишлисту', () => {
    expect(matchCategories('Ручная кофемолка, Скетчбук A5').sort()).toEqual(['art', 'coffee']);
    expect(matchCategories('Чехол для домбры')).toContain('music');
    expect(matchCategories('')).toEqual([]);
  });

  it('ответы опросника дописываются к уже заполненному без повторов', () => {
    expect(mergeList('носки, кружки', ['Кружки', 'свечи', ' '])).toBe('носки, кружки, свечи');
    expect(mergeList('', ['одежда M'])).toBe('одежда M');
  });
});
