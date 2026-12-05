// Локализация (бонус ТЗ, ADR-40): русский — исходный язык, ключ перевода — сама русская строка.
// t('Мои группы') → «Менің топтарым» / «My groups»; подстановки — {name}: t('Привет, {name}!', { name }).
// Язык хранится в localStorage и (у вошедших) на сервере — чтобы уведомления и Telegram приходили на нём же.
// Смена языка перезагружает страницу: t() читает язык в момент вызова, без контекста и лишних ререндеров.
// Словари грузятся лениво (loadDict в main.tsx до первого рендера): русскоязычные их не скачивают вовсе.

export type Lang = 'ru' | 'kk' | 'en';
export const LANGS: { id: Lang; label: string; short: string }[] = [
  { id: 'ru', label: 'Русский', short: 'RU' },
  { id: 'kk', label: 'Қазақша', short: 'KZ' },
  { id: 'en', label: 'English', short: 'EN' },
];

const KEY = 'lang';
// Каталог идей подарков (тексты из src/shared) лежит отдельными словарями: ключи там динамические, их достаёт t(item.title).
// Основной словарь стоит последним — при совпадении ключа выигрывает он.
const DICTS: Record<Exclude<Lang, 'ru'>, Record<string, string>> = { kk: Object.create(null), en: Object.create(null) };
const CATALOG: Record<Exclude<Lang, 'ru'>, Record<string, string>> = { kk: {}, en: {} };

/** Словарь не загрузился (нет сети): до перезагрузки работаем по-русски, выбор в localStorage не трогаем. */
export function fallbackToRu() {
  current = 'ru';
  if (typeof document !== 'undefined') document.documentElement.lang = 'ru';
}

/** Загрузить словарь языка (по умолчанию текущего). Вызывать до импорта модулей, которые зовут t() при загрузке. */
export async function loadDict(l: Lang = current): Promise<void> {
  if (l === 'ru' || Object.keys(DICTS[l]).length) return;
  const [main, cat] =
    l === 'kk'
      ? await Promise.all([import('./kk').then((m) => m.kk), import('./catalog.kk').then((m) => m.catalogKk)])
      : await Promise.all([import('./en').then((m) => m.en), import('./catalog.en').then((m) => m.catalogEn)]);
  CATALOG[l] = cat;
  DICTS[l] = Object.assign(Object.create(null), cat, main);
  delete patterns[l];
}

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

/** Язык выбран на этом устройстве явно (переключателем), а не определён по браузеру. */
export function explicitLang(): boolean {
  try {
    return !!localStorage.getItem(KEY);
  } catch {
    return false;
  }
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

// Идеи «по ответам» собираются из шаблонов («Виниловая пластинка Queen»): в словаре каталога им соответствуют ключи с {x}
// («Виниловая пластинка {artist}»). Строка, которой нет в словаре дословно, сверяется с такими шаблонами; подставленное значение
// переводится, если оно — название жанра и т. п. («рок» → «rock»), а имена и свободный текст остаются как есть.
type Pattern = { re: RegExp; names: string[]; ru: string };
const patterns: Partial<Record<Exclude<Lang, 'ru'>, Pattern[]>> = {};
function patternsOf(l: Exclude<Lang, 'ru'>): Pattern[] {
  return (patterns[l] ??= Object.keys(CATALOG[l])
    .filter((k) => /\{\w+\}/.test(k))
    .map((ru) => {
      const names: string[] = [];
      const src = ru
        .split(/\{(\w+)\}/)
        .map((part, i) => (i % 2 ? (names.push(part), '(.+?)') : part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')))
        .join('');
      return { re: new RegExp(`^${src}$`), names, ru };
    })
    // длинные (конкретные) шаблоны раньше коротких
    .sort((a, b) => b.ru.length - a.ru.length));
}

function viaTemplate(l: Exclude<Lang, 'ru'>, ru: string): string | undefined {
  const d = DICTS[l];
  for (const p of patternsOf(l)) {
    const m = p.re.exec(ru);
    if (!m) continue;
    const vars: Record<string, string> = {};
    p.names.forEach((n, i) => {
      const v = m[i + 1];
      const up = v.charAt(0).toUpperCase() + v.slice(1);
      const lower = v.charAt(0) === v.charAt(0).toLowerCase();
      // значение, подставленное в нижнем регистре («рок»), ищем как «Рок» и возвращаем в нижнем
      // переводим только нарицательные подстановки («рок»), а имена с заглавной («Рок», «Queen») — как ввёл человек
      const tr = lower ? (d[v] ?? d[up]) : undefined;
      vars[n] = tr === undefined ? v : tr === d[v] ? tr : tr.charAt(0).toLowerCase() + tr.slice(1);
    });
    return fill(d[p.ru], vars);
  }
  return undefined;
}

/** Перевод русской строки на текущий язык; нет перевода — русский оригинал. */
export function t(ru: string, vars?: Record<string, string | number>): string {
  if (current === 'ru') return fill(ru, vars);
  const hit = DICTS[current][ru];
  if (hit !== undefined) return fill(hit, vars);
  if (!vars) {
    const viaTpl = viaTemplate(current, ru);
    if (viaTpl !== undefined) return viaTpl;
  }
  return fill(ru, vars);
}

/** Есть ли перевод строки на текущий язык (для текстов с сервера, которые могут быть без перевода). */
export const hasT = (ru: string) => current === 'ru' || ru in DICTS[current] || viaTemplate(current, ru) !== undefined;

/** Для тестов: перевод на заданный язык без смены текущего. */
export function tIn(l: Lang, ru: string): string | undefined {
  return l === 'ru' ? ru : DICTS[l][ru] ?? viaTemplate(l, ru);
}
