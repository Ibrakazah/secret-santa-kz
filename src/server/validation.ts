// Человеческие тексты для ошибок валидации (zod отдаёт английские): на языке пользователя, код/статус не трогаем.
import type { Lang } from '../shared/api.js';
import { sx, asLang } from './i18n.js';

type Issue = { code?: string; path?: PropertyKey[]; message?: string; origin?: string; minimum?: unknown; maximum?: unknown; inclusive?: boolean; expected?: string; format?: string; keys?: string[] };

const LABELS: Record<string, string> = {
  budget: 'бюджет',
  name: 'имя',
  title: 'название',
  url: 'ссылка',
  price: 'цена',
  note: 'заметка',
  text: 'текст',
  lang: 'язык',
  email: 'почта',
  password: 'пароль',
  currency: 'валюта',
};

const field = (l: Lang, path: PropertyKey[] | undefined) => {
  const k = path?.filter((p) => typeof p === 'string').at(-1) as string | undefined;
  if (!k) return null;
  return LABELS[k] ? sx(l, LABELS[k]) : k;
};

/** Понятное сообщение по первой проблеме схемы; кастомные (не английские) тексты схем оставляем как есть. */
export function validationMessage(lang: unknown, issue: Issue | undefined): string {
  const l = asLang(lang);
  const generic = sx(l, 'Проверьте введённые данные');
  if (!issue) return generic;
  const msg = issue.message ?? '';
  if (msg && /[^\x00-\x7F]/.test(msg)) return sx(l, msg);
  const f = field(l, issue.path);
  const num = (v: unknown) => String(v);
  let problem: string | null = null;
  switch (issue.code) {
    case 'too_small': {
      const min = num(issue.minimum);
      if (issue.origin === 'string') problem = Number(issue.minimum) <= 1 ? sx(l, 'не может быть пустым') : sx(l, 'слишком короткое, минимум {n} симв.', { n: min });
      else if (issue.origin === 'array' || issue.origin === 'set') problem = sx(l, 'нужно не меньше {n} элементов', { n: min });
      else problem = issue.inclusive === false ? sx(l, 'должно быть больше {n}', { n: min }) : sx(l, 'не может быть меньше {n}', { n: min });
      break;
    }
    case 'too_big': {
      const max = num(issue.maximum);
      if (issue.origin === 'string') problem = sx(l, 'слишком длинное, максимум {n} симв.', { n: max });
      else if (issue.origin === 'array' || issue.origin === 'set') problem = sx(l, 'не больше {n} элементов', { n: max });
      else problem = issue.inclusive === false ? sx(l, 'должно быть меньше {n}', { n: max }) : sx(l, 'не может быть больше {n}', { n: max });
      break;
    }
    case 'invalid_type':
      problem = issue.expected === 'int' ? sx(l, 'должно быть целым числом') : /undefined/.test(msg) ? sx(l, 'обязательное поле') : sx(l, 'неверный формат значения');
      break;
    case 'invalid_format':
      problem = issue.format === 'url' ? sx(l, 'некорректная ссылка') : sx(l, 'неверный формат значения');
      break;
    case 'invalid_value':
      problem = sx(l, 'недопустимое значение');
      break;
    case 'unrecognized_keys':
      return generic;
    default:
      return generic;
  }
  return f ? sx(l, 'Некорректные данные: {field} — {problem}', { field: f, problem }) : `${generic}: ${problem}`;
}

/** Язык запроса: профиль пользователя, иначе Accept-Language. */
export function requestLang(user: { lang?: unknown } | undefined, acceptLanguage: string | undefined): Lang {
  if (user?.lang) return asLang(user.lang);
  const a = (acceptLanguage ?? '').toLowerCase();
  return a.startsWith('kk') ? 'kk' : a.startsWith('en') ? 'en' : 'ru';
}
