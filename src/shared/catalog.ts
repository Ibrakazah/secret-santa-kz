// Таксономия тегов краудсорсного каталога подарков. Закрытый список: куратор и ИИ выбирают только из него,
// поэтому выдача по тегам предсказуема. Общая для сервера (валидация, автотеги) и фронта (чипы, фильтры).
// Четыре оси: интерес (те же id, что у категорий опросника в gifts.ts), кому, повод и бюджетная корзина.
// Корзина — не тег в карточке, а производная от цены: меняется цена — меняется корзина, ничего вручную править не надо.
import { CATEGORIES } from './gifts.js';
import { convert } from './stores.js';

export type TagKind = 'interest' | 'recipient' | 'occasion';

export type TagInfo = { id: string; kind: TagKind; title: string };

export const INTEREST_TAGS: TagInfo[] = CATEGORIES.map((c) => ({ id: c.id, kind: 'interest', title: c.title }));

export const RECIPIENT_TAGS: TagInfo[] = [
  { id: 'man', kind: 'recipient', title: 'Мужчине' },
  { id: 'woman', kind: 'recipient', title: 'Женщине' },
  { id: 'teen', kind: 'recipient', title: 'Подростку' },
  { id: 'child', kind: 'recipient', title: 'Ребёнку' },
  { id: 'senior', kind: 'recipient', title: 'Старшему поколению' },
  { id: 'couple', kind: 'recipient', title: 'Паре' },
];

export const OCCASION_TAGS: TagInfo[] = [
  { id: 'newyear', kind: 'occasion', title: 'Новый год' },
  { id: 'birthday', kind: 'occasion', title: 'День рождения' },
  { id: 'universal', kind: 'occasion', title: 'На любой случай' },
];

export const ALL_TAGS: TagInfo[] = [...INTEREST_TAGS, ...RECIPIENT_TAGS, ...OCCASION_TAGS];
const BY_ID = new Map(ALL_TAGS.map((t) => [t.id, t]));

export const MAX_TAGS = 8;

export const isTag = (id: string) => BY_ID.has(id);
export const tagKind = (id: string): TagKind | null => BY_ID.get(id)?.kind ?? null;

// ---------- бюджетные корзины (в тенге) ----------
export type BudgetBandId = 'under5k' | '5to15k' | '15to30k' | 'over30k';
/** Границы: [min, max) в тенге. */
export const BUDGET_BANDS: { id: BudgetBandId; title: string; min: number; max: number }[] = [
  { id: 'under5k', title: 'до 5 000 ₸', min: 0, max: 5_000 },
  { id: '5to15k', title: '5–15 тыс. ₸', min: 5_000, max: 15_000 },
  { id: '15to30k', title: '15–30 тыс. ₸', min: 15_000, max: 30_000 },
  { id: 'over30k', title: 'от 30 тыс. ₸', min: 30_000, max: Infinity },
];
export const isBudgetBand = (id: string): id is BudgetBandId => BUDGET_BANDS.some((b) => b.id === id);

/** Корзина по цене и валюте; null — цены нет или валюта неизвестна. Тенге не пересчитываем: convert округляет и сдвинул бы 29 999 в 30 000. */
export function budgetBand(price: number | null | undefined, currency: string | null | undefined): BudgetBandId | null {
  if (price == null || !Number.isFinite(price) || price < 0) return null;
  const kzt = (currency ?? 'KZT') === 'KZT' ? price : convert(price, currency, 'KZT');
  if (kzt == null) return null;
  return BUDGET_BANDS.find((b) => kzt >= b.min && kzt < b.max)?.id ?? null;
}

// ---------- проверка тегов ----------
/** Нормализует список: обрезает, нижний регистр, без повторов, не больше MAX_TAGS. Неизвестные — отдельно. */
export function parseTags(input: unknown): { tags: string[]; unknown: string[] } {
  const tags: string[] = [];
  const unknown: string[] = [];
  if (!Array.isArray(input)) return { tags, unknown };
  for (const raw of input) {
    if (typeof raw !== 'string') continue;
    const t = raw.trim().toLowerCase();
    if (!t) continue;
    if (!isTag(t)) {
      if (!unknown.includes(t)) unknown.push(t.slice(0, 40));
    } else if (!tags.includes(t)) tags.push(t);
  }
  return { tags: tags.slice(0, MAX_TAGS), unknown };
}

/** Можно ли публиковать: все теги из таксономии и есть хотя бы один тег «интерес» или «кому» — иначе карточку нечем искать. */
export function tagsReadyToPublish(tags: string[]): boolean {
  return tags.length > 0 && tags.every(isTag) && tags.some((t) => tagKind(t) === 'interest' || tagKind(t) === 'recipient');
}

// ---------- словарный подбор тегов (запасной путь без ИИ) ----------
// Совпадение — по началу слова (основы), без учёта регистра, «ё» = «е». Ключ с пробелом в конце («мед ») — только целое слово.
// Короткие основы («бег», «специ», «крем», «игр») дают ложные срабатывания («беговел», «специальный», «игрушка»), поэтому они записаны целыми словами.
const KEYWORDS: Record<string, string[]> = {
  coffee: ['кофе', 'кофем', 'эспрессо', 'латте', 'капучино', 'турк', 'чай', 'улун', 'пуэр', 'матча', 'бариста', 'чашк', 'кружк', 'термокружк', 'термос', 'чайник', 'френч-пресс', 'гайвань', 'coffee', 'tea'],
  books: ['книг', 'роман', 'читат', 'kindle', 'электронная книга', 'закладк', 'библиот', 'энциклопед', 'комикс', 'ежедневник', 'блокнот', 'book'],
  games: ['игра ', 'игры ', 'игру ', 'игровой', 'игровая', 'игровые', 'игровых', 'гейм', 'консол', 'playstation', 'xbox', 'nintendo', 'steam', 'аниме', 'манга', 'lego', 'лего', 'конструктор', 'кубик', 'рубик', 'пазл', 'настольн', 'монополи', 'мерч', 'фигурк', 'геймпад', 'джойстик', 'квест', 'puzzle', 'game'],
  sport: ['спорт', 'бег ', 'бега ', 'беговой ', 'беговая ', 'беговые ', 'фитнес', 'йог', 'тренаж', 'трениров', 'велосип', 'лыж', 'сноуборд', 'плаван', 'бассейн', 'гантел', 'эспандер', 'скакалк', 'коврик для', 'шейкер', 'боксерск', 'мяч', 'ролик'],
  travel: ['путешеств', 'дорожн', 'отпуск', 'поход', 'кемпинг', 'палатк', 'рюкзак', 'чемодан', 'туристическ', 'фонарь', 'органайзер для чемодан', 'карта мира', 'travel'],
  home: ['плед', 'свеч', 'интерьер', 'подушк', 'ночник', 'светильник', 'гирлянд', 'тапоч', 'плюш', 'диффузор', 'аромат', 'ваза', 'кашпо', 'шторы', 'постельн', 'полотенц', 'декор', 'кухонн', 'посуд', 'термос', 'термокружк', 'кружк', 'органайзер', 'уют', 'носки', 'шарф', 'варежк', 'перчатк', 'свитер'],
  art: ['рисов', 'скетч', 'акварел', 'маркер', 'краск', 'холст', 'вязан', 'пряж', 'шить', 'вышив', 'керамик', 'лепк', 'каллиграф', 'творчеств', 'карандаш', 'кисти', 'пастел', 'алмазная мозаика', 'раскраск'],
  music: ['музык', 'наушник', 'колонк', 'винил', 'пластинк', 'гитар', 'укулеле', 'домбыр', 'домбр', 'пианино', 'синтезатор', 'микрофон', 'струн', 'медиатор', 'концерт', 'bluetooth колонк', 'headphone', 'airpods'],
  tech: ['гаджет', 'смартфон', 'телефон', 'iphone', 'android', 'ноутбук', 'планшет', 'зарядк', 'кабел', 'повербанк', 'пауэрбанк', 'power bank', 'смарт-часы', 'умные часы', 'трекер', 'клавиатур', 'мышь ', 'мышка', 'флешк', 'роутер', 'адаптер', 'usb', 'wi-fi', 'wifi', 'bluetooth', 'наушник', 'колонк', 'airpods', 'электрон'],
  food: ['кулинар', 'специи ', 'специй ', 'приправ', 'сыр', 'мед ', 'мёд', 'шоколад', 'конфет', 'сладост', 'печень', 'орех', 'варень', 'джем', 'соус', 'выпечк', 'гриль', 'рецепт', 'нож ', 'ножи', 'сковород', 'мультиварк', 'блендер', 'миксер', 'набор для готовки', 'деликатес', 'вино', 'коньяк'],
  plants: ['растен', 'цветок', 'цветы', 'цветочн', 'кашпо', 'горшок', 'садов', 'дач', 'суккулент', 'кактус', 'зелень', 'монстер', 'семена', 'фитолампа', 'флорариум', 'лейка'],
  beauty: ['косметик', 'крем ', 'кремы ', 'крема ', 'маска для', 'спа ', 'ванн', 'массаж', 'парфюм', 'духи', 'туалетная вода', 'маникюр', 'помад', 'тушь', 'шампун', 'гель для душа', 'скраб', 'бомбочк', 'уходов', 'фен ', 'расчёск', 'расческ', 'epilat', 'эпилятор'],
  photo: ['фотоаппарат', 'камер', 'плёнк', 'пленк', 'объектив', 'штатив', 'видео', 'съёмк', 'съемк', 'polaroid', 'instax', 'фотоальбом', 'фотобумаг', 'экшн', 'gopro', 'фото'],
};

const RECIPIENT_KEYWORDS: Record<string, string[]> = {
  man: ['мужск', 'мужчин', 'для него', 'папе', 'отцу', 'мужу', 'brutal'],
  woman: ['женск', 'женщин', 'для неё', 'для нее', 'маме', 'жене', 'девушк'],
  teen: ['подрост', 'teen', 'школьн'],
  child: ['детск', 'для детей', 'малыш', 'для мальчик', 'для девочек', 'для девочк', 'новорожд', 'игрушк', 'развивающ'],
  senior: ['пожил', 'бабушк', 'дедушк', 'для старшего', 'пенсион'],
  couple: ['для пар', 'парный', 'парные', 'для двоих', 'романтическ', 'влюблённ', 'влюбленн'],
};

const OCCASION_KEYWORDS: Record<string, string[]> = {
  newyear: ['новогодн', 'новый год', 'ёлоч', 'елоч', 'ёлка', 'елка', 'рождеств', 'снеговик', 'адвент', 'дед мороз', 'гирлянд', 'санта'],
  birthday: ['день рождения', 'именинник', 'юбилей', 'с днём рождения', 'с днем рождения', 'воздушные шары'],
};

const norm = (s: string) => ` ${s.toLowerCase().replace(/ё/g, 'е')} `;
const stem = (k: string) => k.toLowerCase().replace(/ё/g, 'е');

/** Слово «начинается с» основы: «кофем» найдётся в «кофемашина», но не в «скофемы»; пробел в конце ключа («мед ») требует конца слова. */
function hit(text: string, key: string): boolean {
  const needle = stem(key);
  let i = text.indexOf(needle);
  while (i !== -1) {
    const prev = text[i - 1] ?? ' ';
    if (!/[a-zа-я0-9]/.test(prev)) return true;
    i = text.indexOf(needle, i + 1);
  }
  return false;
}

/**
 * Теги по названию товара — запасной путь без ИИ и первый шаг перед ним.
 * Интересы и «кому» — по словарю; повод — по словарю, а если слов нет, «на любой случай» (universal): так у каждой карточки есть повод.
 * Результат всегда проходит parseTags: только теги из таксономии, не больше MAX_TAGS.
 */
export function keywordTags(title: string): string[] {
  const text = norm(String(title ?? '').slice(0, 300));
  const out: string[] = [];
  const scan = (dict: Record<string, string[]>, limit: number) => {
    let n = 0;
    for (const [tag, words] of Object.entries(dict)) {
      if (n >= limit) break;
      if (words.some((w) => hit(text, w))) {
        out.push(tag);
        n++;
      }
    }
    return n;
  };
  scan(KEYWORDS, 3);
  scan(RECIPIENT_KEYWORDS, 2);
  if (!scan(OCCASION_KEYWORDS, 1)) out.push('universal');
  return parseTags(out).tags;
}

/** Человекочитаемое название тега (для подписей в таблице куратора и чипов). */
export const tagTitle = (id: string) => BY_ID.get(id)?.title ?? id;
