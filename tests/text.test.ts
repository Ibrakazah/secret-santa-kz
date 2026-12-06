import { describe, it, expect } from 'vitest';
import { clipText } from '../src/shared/text';
import { cleanTitle } from '../src/server/routes/unfurl';
import { parseShareText } from '../src/shared/share';

const lone = (s: string) => /[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/.test(s);

describe('clipText: обрезка не рвёт суррогатные пары', () => {
  it('150×«🎁ж» до 120 не оставляет одинокий суррогат', () => {
    const s = '🎁ж'.repeat(150);
    const r = clipText(s, 120);
    expect(r.length).toBeLessThanOrEqual(120);
    expect(lone(r)).toBe(false);
    expect(lone(clipText(s, 121))).toBe(false);
    expect(lone(clipText(s, 122))).toBe(false);
    expect(lone(s.slice(0, 121))).toBe(true); // наивный slice ломал бы строку
  });
  it('короткая строка не меняется; пустая и max=0 безопасны', () => {
    expect(clipText('abc', 5)).toBe('abc');
    expect(clipText('', 3)).toBe('');
    expect(clipText('🎁', 1)).toBe('');
    expect(clipText('🎁', 0)).toBe('');
  });
  it('серверные места: cleanTitle и разбор «Поделиться»', () => {
    expect(lone(cleanTitle('ж' + '🎁'.repeat(150)))).toBe(false);
    const p = parseShareText('ж' + '🎁'.repeat(150) + ' 5 000 ₸ https://kaspi.kz/shop/p/x-1/');
    expect(p?.title?.length).toBeLessThanOrEqual(120);
    expect(lone(p!.title!)).toBe(false);
  });
});
