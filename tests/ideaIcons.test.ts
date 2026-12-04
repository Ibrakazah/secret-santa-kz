import { describe, expect, it } from 'vitest';
import { CATEGORIES } from '../src/shared/gifts';
import { templateIcons } from '../src/shared/ideaTemplates';
import { CATEGORY_ICON, IDEA_ICON_KEYS, ideaRotation, ideaTint, isIdeaIconKey, pickIdeaIcon } from '../src/web/lib/ideaIcon';
import { RENDERED_ICON_KEYS } from '../src/web/components/ideaIcons';

describe('значки идей', () => {
  it('у каждого шаблона идеи задан icon из набора, внутри интереса значки не повторяются', () => {
    const all = templateIcons();
    expect(all.length).toBeGreaterThan(50);
    for (const x of all) expect(isIdeaIconKey(x.icon), `${x.interest}/${x.id}: ${x.icon}`).toBe(true);
    const byInterest = new Map<string, string[]>();
    for (const x of all) byInterest.set(x.interest, [...(byInterest.get(x.interest) ?? []), x.icon]);
    for (const [interest, icons] of byInterest) expect(new Set(icons).size, `${interest}: ${icons.join(',')}`).toBe(icons.length);
  });

  it('каждый ключ набора нарисован, и наоборот', () => {
    expect([...RENDERED_ICON_KEYS].sort()).toEqual([...IDEA_ICON_KEYS].sort());
    expect(new Set(IDEA_ICON_KEYS).size).toBe(IDEA_ICON_KEYS.length);
    for (const k of Object.values(CATEGORY_ICON)) expect(isIdeaIconKey(k)).toBe(true);
  });

  it('pickIdeaIcon: примеры из брифа', () => {
    expect(pickIdeaIcon('Набор для каллиграфии', 'creative')).toBe('pen');
    expect(pickIdeaIcon('Книга «Тайная история»', 'books')).toBe('book');
    expect(pickIdeaIcon('Кружка с принтом', 'home')).toBe('mug');
    expect(pickIdeaIcon('Что-то непонятное', 'coffee')).toBe('coffee-beans');
  });

  it('pickIdeaIcon: запасные варианты — категория, подарок, буква-марка', () => {
    expect(pickIdeaIcon('Нечто', 'tech', new Set(['powerbank']))).toBe('gift');
    expect(pickIdeaIcon('Нечто', 'tech', new Set(['powerbank', 'gift']))).toBe('letter');
    expect(pickIdeaIcon('Нечто')).toBe('gift');
  });

  it('значки каталога внутри категории не повторяются', () => {
    for (const c of CATEGORIES) {
      const keys = c.gifts.map((g) => pickIdeaIcon(g.title, c.id));
      expect(new Set(keys).size, `${c.id}: ${keys.join(',')}`).toBe(keys.length);
    }
  });

  it('тинт и поворот зависят от названия и укладываются в границы', () => {
    for (const t of ['а', 'Кружка', 'Пазл на 1000 деталей', 'Набор для вышивки', 'x'.repeat(50)]) {
      expect(ideaTint(t)).toMatch(/^hsl\(\d{1,3} 45% 55%\)$/);
      const r = ideaRotation(t);
      expect(r).toBeGreaterThanOrEqual(-4);
      expect(r).toBeLessThanOrEqual(4);
    }
    expect(ideaTint('Кружка')).toBe(ideaTint('Кружка'));
  });
});
