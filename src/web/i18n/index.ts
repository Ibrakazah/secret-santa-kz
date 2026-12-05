// Локализация (бонус ТЗ, ADR-40): русский — исходный язык, ключ перевода — сама русская строка.
// t('Мои группы') → «Менің топтарым» / «My groups»; подстановки — {name}: t('Привет, {name}!', { name }).
// Язык хранится в localStorage и (у вошедших) на сервере — чтобы уведомления и Telegram приходили на нём же.
// Смена языка перезагружает страницу: t() читает язык в момент вызова, без контекста и лишних ререндеров.
import { kk } from './kk';
import { en } from './en';

export type Lang = 'ru' | 'kk' | 'en';
export const LANGS: { id: Lang; label: string; short: string }[] = [
  { id: 'ru', label: 'Русский', short: 'RU' },
  { id: 'kk', label: 'Қазақша', short: 'KZ' },
  { id: 'en', label: 'English', short: 'EN' },
];

const KEY = 'lang';
const DICTS: Record<Exclude<Lang, 'ru'>, Record<string, string>> = { kk, en };

function detect(): Lang {
  try {
    const saved = localStorage.getItem(KEY);
    if (saved === 'ru' || saved === 'kk' || saved === 'en') return saved;
  } catch {
    /* приватный режим */
  }
  const nav = (typeof navigator !== 'undefined' && navigator.language) || 'ru';
  if (/^kk/i.test(nav)) return 'kk';
  if (/^en/i.test(nav)) return 'en';
  return 'ru';
}

let current: Lang = typeof window === 'undefined' ? 'ru' : detect();
if (typeof document !== 'undefined') document.documentElement.lang = current;

export const lang = () => current;

/** Локаль для Intl (даты, числа). */
// Для kk — 'ru-RU': числа в Казахстане пишут так же (20 000), а казахских данных Intl во многих браузерах нет
// («20,000», «M12 11»); даты для kk собирает lib/format.ts dfmt().
export const locale = () => (current === 'en' ? 'en-GB' : 'ru-RU');

export function setLang(l: Lang) {
  try {
    localStorage.setItem(KEY, l);
  } catch {
    /* ignore */
  }
  current = l;
}

const fill = (s: string, vars?: Record<string, string | number>) =>
  vars ? s.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m)) : s;

/** Перевод русской строки на текущий язык; нет перевода — русский оригинал. */
export function t(ru: string, vars?: Record<string, string | number>): string {
  if (current === 'ru') return fill(ru, vars);
  return fill(DICTS[current][ru] ?? ru, vars);
}

/** Есть ли перевод строки на текущий язык (для текстов с сервера, которые могут быть без перевода). */
export const hasT = (ru: string) => current === 'ru' || ru in DICTS[current];

/** Для тестов: перевод на заданный язык без смены текущего. */
export function tIn(l: Lang, ru: string): string | undefined {
  return l === 'ru' ? ru : DICTS[l][ru];
}
