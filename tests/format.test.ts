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
