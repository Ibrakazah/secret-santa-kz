import { describe, expect, it } from 'vitest';
import type { CatalogItem } from '../src/shared/api';
import { buildFeed, cleanTitle, diversify, isKidsItem, kindKey } from '../src/web/lib/catalog';

const mk = (id: string, title: string, tags: string[], price = 5000): CatalogItem => ({
  id, url: `https://kaspi.kz/${id}`, title, imageUrl: null, price, currency: 'KZT', budgetBand: '5to15k', store: 'Kaspi', tags, matched: 1, checkedAt: null,
});

describe('показ каталога', () => {
  it('cleanTitle убирает артикулы и поднимает первую букву', () => {
    expect(cleanTitle('френч-пресс  Bodum 12345678_abc  стеклянный')).toBe('Френч-пресс Bodum стеклянный');
  });

  it('kindKey: френч-прессы — одна подкатегория', () => {
    expect(kindKey('Френч-пресс Bodum')).toBe(kindKey('Пресс для кофе Esprit'));
    expect(kindKey('Френч-пресс Bodum')).not.toBe(kindKey('Кофемолка ручная'));
  });

  it('diversify: в первых шести нет двух товаров одной подкатегории, интересы чередуются', () => {
    const items = [
      mk('1', 'Френч-пресс A', ['coffee']), mk('2', 'Френч-пресс B', ['coffee']), mk('3', 'Френч-пресс C', ['coffee']),
      mk('4', 'Кофемолка', ['coffee']), mk('5', 'Книга «Роман»', ['books']), mk('6', 'Плед', ['home']), mk('7', 'Кружка', ['coffee']), mk('8', 'Свеча', ['home']),
    ];
    const out = diversify(items, 6);
    const first6 = out.slice(0, 6).map((x) => kindKey(x.title));
    expect(new Set(first6).size).toBe(first6.length);
    expect(out.slice(0, 6).filter((x) => /Френч/.test(x.title))).toHaveLength(1);
    expect(out).toHaveLength(items.length);
    // соседние — из разных интересов, пока есть из чего выбирать
    expect(out[0].tags[0]).not.toBe(out[1].tags[0]);
  });

  it('детские товары не попадают во взрослую выдачу', () => {
    expect(isKidsItem(mk('k', 'Конструктор детский', ['games']))).toBe(true);
    const pages = [{ items: [mk('1', 'Детская кружка', ['coffee']), mk('2', 'Кружка', ['coffee'], 3000)], nextCursor: null }];
    expect(buildFeed(pages, { tags: ['coffee'], budget: 0, currency: 'KZT' }).map((x) => x.id)).toEqual(['2']);
    expect(buildFeed(pages, { tags: ['child'], budget: 0, currency: 'KZT' })).toHaveLength(2);
  });

  it('жалоба убирает карточку, дубли между страницами не показываются', () => {
    const pages = [
      { items: [mk('1', 'Кружка', ['coffee']), mk('2', 'Плед', ['home'])], nextCursor: '2' },
      { items: [mk('2', 'Плед', ['home']), mk('3', 'Свеча', ['home'])], nextCursor: null },
    ];
    const ids = buildFeed(pages, { tags: [], budget: 0, currency: 'KZT', gone: new Set(['1']) }).map((x) => x.id);
    expect(ids).toEqual(['2', '3']);
  });
});
