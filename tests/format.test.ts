// Форматирование дат не падает на битой дате ни на одном языке.
import { describe, it, expect, beforeAll } from 'vitest';
import { dfmt, dateTimeRu, timeRu, relTime } from '../src/web/lib/format';
import { setLang, loadDict } from '../src/web/i18n';

describe('битая дата', () => {
  beforeAll(() => loadDict('kk'));
  for (const l of ['ru', 'kk', 'en'] as const) {
    it(`${l}: прочерк вместо исключения и «Invalid Date»`, () => {
      setLang(l);
      expect(dfmt(new Date('x'), { day: 'numeric', month: 'long' })).toBe('—');
      expect(dateTimeRu('x')).toBe('—');
      expect(timeRu('x')).toBe('—');
      expect(relTime('x')).not.toMatch(/Invalid|NaN/);
    });
  }
  it('kk: обычная дата по-казахски', () => {
    setLang('kk');
    expect(dfmt(new Date(2026, 11, 25), { day: 'numeric', month: 'long' })).toMatch(/^25 /);
    setLang('ru');
  });
});

describe('пометка к цене с сервера', () => {
  it('en: обе части переведены, числа и дата сохранены; ru — как есть', async () => {
    const { priceNoteText } = await import('../src/web/lib/format');
    await loadDict('en');
    const note = 'по истории цен WB на 05.12.2026; ≈ из 1 990 ₽ по ориентировочному курсу';
    setLang('en');
    expect(priceNoteText(note)).toBe('from WB price history on 05.12.2026; ≈ converted from 1 990 ₽ at an approximate rate');
    setLang('ru');
    expect(priceNoteText(note)).toBe(note);
  });
});
