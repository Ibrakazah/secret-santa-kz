// Полнота перевода каталога идей подарков (ADR-40): тексты из src/shared показываются через t(item.title), то есть ключи динамические
// и tests/i18n-web.test.ts их не видит. Здесь перебираем сами данные: категории, идеи, вопросы опросника, шаблоны «по ответам»,
// теги каталога и названия магазинов — каждая видимая строка должна быть в словаре каталога (или в основном) для kk и en.
import { afterEach, beforeAll, describe, it, expect } from 'vitest';
import { CATEGORIES } from '../src/shared/gifts';
import { usableIdea, type IdeaRow } from '../src/shared/ideaSource';
import ideasSource from './i18n-ideas-source.json';
import { INTEREST_QUESTIONS } from '../src/shared/quiz';
import { TEMPLATES } from '../src/shared/ideaTemplates';
import { BUDGET_BANDS, OCCASION_TAGS, RECIPIENT_TAGS } from '../src/shared/catalog';
import { allStores } from '../src/shared/stores';
import { kk } from '../src/web/i18n/kk';
import { en } from '../src/web/i18n/en';
import { catalogKk } from '../src/web/i18n/catalog.kk';
import { catalogEn } from '../src/web/i18n/catalog.en';
import { loadDict, setLang, t } from '../src/web/i18n';

const CYR = /[А-Яа-яЁё]/;

/** Каждая строка каталога, которую видит пользователь, с указанием источника (для сообщения об ошибке). */
function visible(): Map<string, string> {
  const out = new Map<string, string>();
  const add = (s: string | undefined, from: string) => {
    if (s) out.set(s, from);
  };
  for (const c of CATEGORIES) {
    add(c.title, `категория ${c.id}`);
    for (const g of c.gifts) {
      add(g.title, `идея ${g.id}`);
      add(g.why, `идея ${g.id} (why)`);
    }
  }
  // база идей santa-ideas (снимок tests/i18n-ideas-source.json): сервер отдаёт из неё русские title/why, фронт переводит их через t().
  // Кураторские id содержат дефис (hm-candle); id без дефиса — произвольные записи, добавленные вручную в источнике, их не переводим
  for (const r of ideasSource as IdeaRow[]) {
    if (!r.id.includes('-') || !usableIdea(r)) continue;
    add(r.title, `идея источника ${r.id}`);
    add(r.why, `идея источника ${r.id} (why)`);
  }
  for (const [interest, qs] of Object.entries(INTEREST_QUESTIONS)) {
    for (const q of qs) {
      add(q.label, `вопрос ${interest}/${q.id}`);
      add(q.placeholder, `подсказка ${interest}/${q.id}`);
      for (const o of q.options ?? []) add(o.label, `вариант ${interest}/${q.id}/${o.id}`);
    }
  }
  // шаблоны «по ответам»: подставляем {имя вопроса}, чтобы получить ключ вида «Виниловая пластинка {artist}»;
  // два прогона — «все варианты выбраны» и «ничего не выбрано» — покрывают обе ветки тернарных выражений
  for (const has of [true, false]) {
    const ctx = { a: {}, t: (q: string) => `{${q}}`, l: (q: string) => (has ? [`{${q}}`, `{${q}}`] : []), has: () => has, label: (q: string) => `{${q}}` };
    for (const tpl of TEMPLATES) {
      const made = tpl.make(ctx);
      for (const sp of Array.isArray(made) ? made : [made]) {
        add(sp.title, `шаблон ${tpl.interest}/${tpl.id}`);
        add(sp.why, `шаблон ${tpl.interest}/${tpl.id} (why)`);
      }
    }
  }
  for (const x of [...RECIPIENT_TAGS, ...OCCASION_TAGS]) add(x.title, `тег ${x.id}`);
  for (const b of BUDGET_BANDS) add(b.title, `корзина ${b.id}`);
  // названия латиницей (Kaspi, Ozon…) не переводятся, в словарь нужны только русские («Технодом»)
  for (const s of allStores()) if (CYR.test(s.name)) add(s.name, `магазин ${s.id}`);
  return out;
}

const holes = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(',');

describe('перевод каталога идей подарков', () => {
  const all = visible();
  it('строк много — перебор действительно видит весь каталог', () => {
    expect(all.size).toBeGreaterThan(600);
  });
  for (const [name, catalog, main] of [['kk', catalogKk, kk], ['en', catalogEn, en]] as const) {
    const dict: Record<string, string> = { ...catalog, ...main };
    it(`${name}: нет пропущенных строк каталога`, () => {
      expect([...all].filter(([ru]) => !(ru in dict)).map(([ru, from]) => `${from}: ${ru}`)).toEqual([]);
    });
    it(`${name}: подстановки совпадают, перевод не пустой`, () => {
      const bad = Object.entries(catalog).filter(([ru, tr]) => !tr.trim() || holes(ru) !== holes(tr));
      expect(bad).toEqual([]);
    });
    it(`${name}: в словаре каталога нет лишних ключей`, () => {
      expect(Object.keys(catalog).filter((ru) => !all.has(ru))).toEqual([]);
    });
  }
  it('en: в английских переводах нет кириллицы', () => {
    expect(Object.entries(catalogEn).filter(([, tr]) => CYR.test(tr))).toEqual([]);
  });
  it('kk: казахский перевод не остался русским оригиналом (кроме слов, совпадающих в обоих языках)', () => {
    const same = Object.entries(catalogKk).filter(([ru, tr]) => ru === tr && ru.split(/\s+/).length > 2);
    expect(same).toEqual([]);
  });
});

describe('t() для идей «по ответам»', () => {
  beforeAll(async () => {
    await loadDict('kk');
    await loadDict('en');
  });
  afterEach(() => setLang('ru'));
  it('подставляет ответ в шаблон: имя остаётся, жанр переводится', () => {
    setLang('kk');
    expect(t('Виниловая пластинка Queen')).toBe('Queen винил пластинкасы');
    expect(t('Пластинка в жанре «рок»')).toBe('«рок» жанрындағы пластинка');
    setLang('en');
    expect(t('Виниловая пластинка Queen')).toBe('Vinyl record by Queen');
    expect(t('Пластинка в жанре «комиксы и манга»')).toBe('A record in the "comics and manga" genre');
    expect(t('Книга автора: Абай')).toBe('A book by Абай');
  });
  it('на русском и без шаблона строка не меняется', () => {
    expect(t('Виниловая пластинка Queen')).toBe('Виниловая пластинка Queen');
    setLang('en');
    expect(t('Совсем неизвестная строка')).toBe('Совсем неизвестная строка');
  });
  it('обычный ключ с подстановкой работает как раньше', () => {
    setLang('en');
    expect(t('Добавить в вишлист: {title}', { title: 'X' })).toContain('X');
  });
});
