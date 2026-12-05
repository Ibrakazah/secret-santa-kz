// Полнота перевода интерфейса (ADR-40): каждый ключ t()/tr()/plural() в src/web есть в kk и en,
// подстановки {x} в переводе те же, что в оригинале.
import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { kk } from '../src/web/i18n/kk';
import { en } from '../src/web/i18n/en';

const WEB = 'src/web';
const walk = (d: string, out: string[] = []): string[] => {
  for (const f of readdirSync(d)) {
    const p = join(d, f);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.tsx?$/.test(f) && !p.includes(join('i18n', 'kk')) && !p.includes(join('i18n', 'en'))) out.push(p);
  }
  return out;
};

// строковый литерал: '…', "…" или `…` без ${}; \x — экранирование
const LIT = String.raw`('(?:[^'\\\n]|\\.)*'|"(?:[^"\\\n]|\\.)*"|` + '`(?:[^`\\\\$]|\\\\.)*`)';
const unq = (lit: string) => (0, eval)(lit) as string;
function keys() {
  const out = new Map<string, string>();
  const one = new RegExp(String.raw`(?<![\w.])(?:t|tr)\(\s*` + LIT, 'g');
  const pl = new RegExp(String.raw`(?<![\w.])plural\(\s*[^,]+,\s*` + LIT + String.raw`\s*,\s*` + LIT + String.raw`\s*,\s*` + LIT, 'g');
  for (const f of walk(WEB)) {
    // комментарии не считаем: в них бывают примеры вызова t()
    const src = readFileSync(f, 'utf8').replace(/^\s*\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
    for (const m of src.matchAll(one)) out.set(unq(m[1]), f);
    for (const m of src.matchAll(pl)) for (const x of [m[1], m[3]]) out.set(unq(x), f);
  }
  return out;
}

const holes = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(',');

describe('перевод интерфейса', () => {
  const all = keys();
  it('ключей много — t() действительно используется', () => {
    expect(all.size).toBeGreaterThan(800);
  });
  for (const [name, dict] of [['kk', kk], ['en', en]] as const) {
    it(`${name}: нет пропущенных ключей`, () => {
      expect([...all].filter(([k]) => !(k in dict)).map(([k, f]) => `${f}: ${k}`)).toEqual([]);
    });
    it(`${name}: подстановки совпадают, перевод не пустой`, () => {
      const bad = Object.entries(dict).filter(([ru, tr]) => !tr.trim() || holes(ru) !== holes(tr));
      expect(bad).toEqual([]);
    });
  }
});

// Сообщения validation с сервера, которые видит пользователь, переводятся (ADR-40); технические — общий текст.
describe('ошибки сервера на языке интерфейса', () => {
  const USER_FACING = [
    'Фото слишком большое: не больше 300 КБ',
    'Фото повреждено: ожидается JPEG',
    'Ссылка должна быть https и вести на известный магазин',
    'Не удалось получить данные по ссылке — заполните вручную',
    'Нельзя одобрить карточку без названия',
    'Текущий пароль неверный',
    'Код неверный или устарел — запросите новый',
    'Дата жеребьёвки уже прошла',
    'Дата вручения не может быть раньше жеребьёвки',
    'Раскрытие не может быть раньше жеребьёвки',
  ];
  for (const [name, dict] of [['kk', kk], ['en', en]] as const) {
    it(`${name}: перевод есть`, () => {
      expect(USER_FACING.filter((k) => !(k in dict))).toEqual([]);
    });
  }
  it('сообщение с числом переводится через шаблон {n}', async () => {
    const { setLang, loadDict } = await import('../src/web/i18n');
    const { serverText } = await import('../src/web/lib/api');
    await loadDict('en');
    setLang('en');
    expect(serverText('В вишлисте не больше 50 позиций')).toBe('A wishlist holds at most 50 items');
    expect(serverText('Совсем неизвестная ошибка 7')).toBeUndefined();
    setLang('ru');
    expect(serverText('Совсем неизвестная ошибка 7')).toBe('Совсем неизвестная ошибка 7');
  });
});
