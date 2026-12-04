// Конкретные идеи по ответам опросника: шаблоны названий с подстановкой («Виниловая пластинка {artist}»).
// Это не ИИ: правила и тексты лежат в коде, результат детерминирован и работает офлайн. Общий для сервера (POST /api/ideas) и фронта.
import {
  CATEGORIES, isBanned, isInappropriateIdea, kaspiSearch, priceIn, recommend, wildberriesSearch,
  type GiftCategory, type GiftKind,
} from './gifts.js';
import { answerList, answerText, interestQuestions, type InterestAnswers, type InterestDetails } from './quiz.js';

export type SuggestedIdea = {
  /** Встроенная/базовая идея — её id; идея по ответам — `tpl:<интерес>:<шаблон>[:<n>]`. */
  id: string;
  interest: string;
  /** Своя иконка у каждой идеи. */
  emoji: string;
  title: string;
  why: string;
  priceMin: number;
  priceMax: number;
  searchQuery: string;
  kind: GiftKind;
  /** true — идея построена по ответам опросника (с названием группы, жанром, платформой…). */
  specific: boolean;
  links: { kaspi: string; wildberries: string };
};

type Spec = { key: string; emoji: string; /** Ключ значка из src/web/components/ideaIcons.tsx (внутри интереса не повторяется). */ icon: string; title: string; why: string; min: number; max: number; q: string; kind?: GiftKind };
type Ctx = {
  a: InterestAnswers;
  /** Ответ на текстовый вопрос. */
  t: (q: string) => string;
  /** Выбранные варианты (chips/choice) — id. */
  l: (q: string) => string[];
  has: (q: string, id: string) => boolean;
  /** Подпись варианта по id. */
  label: (q: string, id: string) => string;
};
type Template = { interest: string; id: string; when: (c: Ctx) => boolean; make: (c: Ctx) => Spec | Spec[] };

const s = (key: string, emoji: string, icon: string, title: string, why: string, min: number, max: number, q: string, kind: GiftKind = 'thing'): Spec => ({ key, emoji, icon, title, why, min, max, q, kind });

const lc = (x: string) => x.charAt(0).toLowerCase() + x.slice(1);

export const TEMPLATES: Template[] = [
  // ---------- музыка ----------
  {
    interest: 'music', id: 'vinyl-artist', when: (c) => !!c.t('artist') && c.has('format', 'vinyl'),
    make: (c) => s('v', '💿', 'vinyl', `Виниловая пластинка ${c.t('artist')}`, 'Любимая музыка на виниле — слушать и ставить на полку.', 12000, 35000, `${c.t('artist')} виниловая пластинка`),
  },
  {
    interest: 'music', id: 'merch-artist', when: (c) => !!c.t('artist') && c.has('format', 'merch'),
    make: (c) => s('m', '🪩', 'frame', `Постер, кружка или стикеры ${c.t('artist')}`, 'Небольшой мерч любимой группы — на стену или на рабочий стол.', 3000, 9000, `${c.t('artist')} постер кружка мерч`),
  },
  {
    interest: 'music', id: 'concert-artist', when: (c) => !!c.t('artist') && c.has('format', 'concerts'),
    make: (c) => s('c', '🎫', 'ticket', `Билет на концерт ${c.t('artist')}`, 'Живой звук любимого исполнителя — вечер, который запомнится.', 8000, 40000, `билеты на концерт ${c.t('artist')}`, 'experience'),
  },
  {
    interest: 'music', id: 'album-artist', when: (c) => !!c.t('artist') && !c.has('format', 'vinyl') && !c.has('format', 'merch') && !c.has('format', 'concerts'),
    make: (c) => s('a', '🎼', 'cd', `Подарочное издание альбома ${c.t('artist')}`, 'Коллекционная версия любимой музыки — приятно держать в руках.', 6000, 20000, `${c.t('artist')} альбом подарочное издание`),
  },
  {
    interest: 'music', id: 'vinyl-genre', when: (c) => !c.t('artist') && c.has('format', 'vinyl') && c.l('genres').length > 0,
    make: (c) => c.l('genres').slice(0, 2).map((g, i) => s(`vg${i}`, i ? '🎻' : '🥁', i ? 'guitar' : 'note', `Пластинка в жанре «${lc(c.label('genres', g))}»`, 'Классика жанра на виниле — повод включить проигрыватель.', 9000, 25000, `виниловая пластинка ${lc(c.label('genres', g))}`)),
  },
  {
    interest: 'music', id: 'concert-genre', when: (c) => !c.t('artist') && c.has('format', 'concerts') && c.l('genres').length > 0,
    make: (c) => s('cg', '🎷', 'microphone', `Билет на концерт: ${lc(c.label('genres', c.l('genres')[0]))}`, 'Живая музыка любимого жанра.', 8000, 30000, `билеты на концерт ${lc(c.label('genres', c.l('genres')[0]))}`, 'experience'),
  },

  // ---------- кофе и чай ----------
  { interest: 'coffee', id: 'pourover', when: (c) => c.has('brew', 'pourover'), make: () => s('p', '🌤️', 'coffee-beans', 'Свежая обжарка для пуровера', 'Светлая обжарка для фильтра раскрывает яркие ноты.', 4000, 9000, 'кофе для фильтра светлая обжарка в зернах') },
  {
    interest: 'coffee', id: 'espresso', when: (c) => c.has('brew', 'espresso'),
    make: (c) => s('e', '🫗', 'mug', c.has('taste', 'milk') ? 'Кофе для капучино и латте' : 'Кофе в зёрнах для эспрессо', 'Смесь, подобранная под кофемашину или рожковую.', 4000, 9000, c.has('taste', 'milk') ? 'кофе в зернах для капучино' : 'кофе в зернах для эспрессо'),
  },
  { interest: 'coffee', id: 'turka', when: (c) => c.has('brew', 'turka'), make: () => s('t', '🏜️', 'cezve', 'Кофе тонкого помола для турки', 'Для настоящего кофе по-восточному, с пенкой.', 3000, 7000, 'кофе молотый для турки') },
  { interest: 'coffee', id: 'press', when: (c) => c.has('brew', 'press'), make: () => s('pr', '🧪', 'french-press', 'Кофе крупного помола для френч-пресса', 'Насыщенный вкус без бумажного фильтра.', 3000, 8000, 'кофе крупный помол для френч пресса') },
  { interest: 'coffee', id: 'capsule', when: (c) => c.has('brew', 'capsule'), make: () => s('cp', '📦', 'box', 'Набор пробников кофе разных обжарок', 'Попробовать разное и найти свой любимый вкус.', 3000, 8000, 'набор пробников кофе') },
  { interest: 'coffee', id: 'tea-green', when: (c) => c.has('taste', 'green') && !c.has('drink', 'coffee'), make: () => s('tg', '🍃', 'leaf', 'Набор зелёных чаёв и улунов', 'Лёгкие, ароматные сорта для неспешного чаепития.', 4000, 12000, 'набор зеленого чая и улун подарочный') },
  { interest: 'coffee', id: 'tea-black', when: (c) => c.has('taste', 'black') && !c.has('drink', 'coffee'), make: () => s('tb', '🌰', 'teapot', 'Набор пуэров и чёрных чаёв', 'Насыщенные, согревающие сорта на зимние вечера.', 4000, 12000, 'набор пуэр красный чай подарочный') },
  { interest: 'coffee', id: 'tea-herbal', when: (c) => c.has('taste', 'herbal'), make: () => s('th', '🌼', 'flower', 'Травяные сборы в красивой упаковке', 'Мята, чабрец и ромашка для спокойного вечера.', 3000, 8000, 'травяной чай подарочный набор') },

  // ---------- книги ----------
  {
    interest: 'books', id: 'author', when: (c) => !!c.t('author'),
    make: (c) => s('a', '✍️', 'pen', `Книга автора: ${c.t('author')}`, 'Новая или подарочная книга любимого автора.', 3000, 12000, `${c.t('author')} книга`),
  },
  {
    interest: 'books', id: 'genre', when: (c) => c.l('genres').length > 0,
    make: (c) => c.l('genres').slice(0, 2).map((g, i) => s(`g${i}`, i ? '📕' : '📗', i ? 'books-stack' : 'book', `Книга в жанре «${lc(c.label('genres', g))}»`, 'Свежий бестселлер или признанная классика этого жанра.', 3000, 9000, `${lc(c.label('genres', g))} книга бестселлер`)),
  },

  // ---------- игры ----------
  { interest: 'games', id: 'ps', when: (c) => c.has('platform', 'ps'), make: () => s('ps', '🔵', 'gamepad', 'Карта пополнения PlayStation Store', 'Сам выберет игру — без риска дубликата.', 5000, 25000, 'карта пополнения playstation store') },
  { interest: 'games', id: 'xbox', when: (c) => c.has('platform', 'xbox'), make: () => s('xb', '🟢', 'joystick', 'Карта пополнения Xbox', 'Игры или подписка Game Pass на выбор.', 5000, 25000, 'карта пополнения xbox') },
  { interest: 'games', id: 'switch', when: (c) => c.has('platform', 'switch'), make: () => s('sw', '🔴', 'card', 'Карта Nintendo eShop', 'Игры для Switch на любой вкус.', 5000, 20000, 'карта nintendo eshop') },
  { interest: 'games', id: 'pc', when: (c) => c.has('platform', 'pc'), make: () => s('pc', '🖱️', 'mouse', 'Карта пополнения Steam', 'Купит ту игру, что давно в списке желаемого.', 5000, 25000, 'карта пополнения steam') },
  { interest: 'games', id: 'mobile', when: (c) => c.has('platform', 'mobile'), make: () => s('mb', '📲', 'phone', 'Подарочная карта Google Play или App Store', 'Для игр и подписок на телефоне.', 3000, 15000, 'подарочная карта google play app store') },
  {
    interest: 'games', id: 'favorite', when: (c) => !!c.t('favorite'),
    make: (c) => s('f', '🏆', 'trophy', `Фигурка или артбук по «${c.t('favorite')}»`, 'Любимая вселенная — на полку или на стол.', 5000, 20000, `${c.t('favorite')} фигурка артбук`),
  },
  { interest: 'games', id: 'board-strategy', when: (c) => c.has('board', 'strategy'), make: () => s('bs', '♟️', 'chess', 'Стратегическая настольная игра', 'Партия на вечер: думать, договариваться, побеждать.', 8000, 25000, 'стратегическая настольная игра') },
  { interest: 'games', id: 'board-party', when: (c) => c.has('board', 'party'), make: () => s('bp', '🥳', 'dice', 'Настольная игра для шумной компании', 'Простые правила и много смеха.', 5000, 15000, 'настольная игра для вечеринки') },
  { interest: 'games', id: 'board-coop', when: (c) => c.has('board', 'coop'), make: () => s('bc', '🤝', 'puzzle', 'Кооперативная настольная игра', 'Все играют вместе против игры — без проигравших.', 8000, 22000, 'кооперативная настольная игра') },
  { interest: 'games', id: 'board-logic', when: (c) => c.has('board', 'logic'), make: () => s('bl', '🔐', 'cube', 'Набор головоломок и логических игр', 'Для тихого вечера с чаем.', 3000, 10000, 'логические головоломки набор') },

  // ---------- спорт ----------
  { interest: 'sport', id: 'run', when: (c) => c.has('kind', 'run'), make: () => [s('r1', '🏅', 'medal', 'Беговой пояс для телефона и ключей', 'Руки свободны, всё нужное с собой.', 3000, 8000, 'беговой пояс для телефона'), s('r2', '🏁', 'flag', 'Стартовый взнос на забег', 'Цель на весну и повод тренироваться.', 5000, 20000, 'стартовый взнос забег алматы', 'experience')] },
  { interest: 'sport', id: 'gym', when: (c) => c.has('kind', 'gym'), make: () => [s('g1', '🏋️', 'bottle', 'Шейкер для воды и коктейлей', 'Удобно брать в зал, не протекает.', 2000, 5000, 'шейкер спортивный'), s('g2', '📋', 'notebook', 'Тренировочный дневник', 'Записывать веса и прогресс — лучшая мотивация.', 2500, 6000, 'дневник тренировок')] },
  { interest: 'sport', id: 'yoga', when: (c) => c.has('kind', 'yoga'), make: () => s('y', '🪷', 'lotus', 'Блоки и ремень для йоги', 'Помогают глубже растянуться и держать позы.', 3000, 9000, 'набор для йоги блоки ремень') },
  { interest: 'sport', id: 'cycling', when: (c) => c.has('kind', 'cycling'), make: () => [s('c1', '🚴', 'bicycle', 'Комплект велофонарей', 'Безопасные вечерние поездки.', 3000, 9000, 'велофонарь комплект'), s('c2', '🛞', 'phone', 'Держатель телефона на руль', 'Маршрут всегда перед глазами.', 2500, 7000, 'держатель телефона на велосипед')] },
  { interest: 'sport', id: 'swim', when: (c) => c.has('kind', 'swim'), make: () => s('sw', '🏊', 'goggles', 'Сертификат на разовые посещения бассейна', 'Свободное плавание без абонемента.', 6000, 15000, 'абонемент в бассейн сертификат', 'experience') },
  { interest: 'sport', id: 'ski', when: (c) => c.has('kind', 'ski'), make: () => [s('s1', '⛷️', 'snowflake', 'Ски-пасс на день', 'День на склоне — лучший зимний подарок.', 6000, 20000, 'ски-пасс шымбулак', 'experience'), s('s2', '🔥', 'flame', 'Химические грелки для рук и ног', 'Тепло на подъёмнике и в походе.', 1500, 4000, 'грелки для рук химические')] },
  { interest: 'sport', id: 'hike', when: (c) => c.has('kind', 'hike'), make: () => [s('h1', '🥾', 'thermos', 'Термос для походов', 'Горячий чай на привале.', 5000, 15000, 'термос туристический 1 литр'), s('h2', '🦯', 'pole', 'Трекинговые палки', 'Легче идти в гору и спускаться.', 10000, 25000, 'трекинговые палки')] },
  { interest: 'sport', id: 'climb', when: (c) => c.has('kind', 'climb'), make: () => s('cl', '🪨', 'chalk', 'Магнезия и мешочек для магнезии', 'Сухие руки и надёжный хват.', 2000, 6000, 'магнезия для скалолазания мешочек') },
  { interest: 'sport', id: 'martial', when: (c) => c.has('kind', 'martial'), make: () => s('m', '🥋', 'duffel', 'Сумка для тренировок и бутылка', 'Всё для зала в одном месте.', 5000, 15000, 'сумка спортивная для тренировок') },
  { interest: 'sport', id: 'start', when: (c) => c.has('level', 'start'), make: () => s('st', '🌟', 'star', 'Пробные занятия или абонемент для новичка', 'Лучший старт — с тренером и без лишних трат.', 5000, 15000, 'пробное занятие фитнес йога сертификат', 'experience') },
  { interest: 'sport', id: 'other', when: (c) => !!c.t('other'), make: (c) => s('o', '🎯', 'target', `Аксессуар для увлечения: ${c.t('other')}`, 'Полезная мелочь для любимого спорта.', 4000, 15000, `${c.t('other')} аксессуары`) },

  // ---------- творчество ----------
  { interest: 'art', id: 'drawing', when: (c) => c.has('craft', 'drawing'), make: () => s('d', '🖊️', 'pen', 'Набор линеров и гелевых ручек', 'Чёткие линии и яркие акценты в скетчах.', 3000, 9000, 'набор линеров для скетчинга') },
  { interest: 'art', id: 'watercolor', when: (c) => c.has('craft', 'watercolor'), make: () => [s('w1', '📜', 'notebook', 'Акварельная бумага в блоке', 'Не коробится от воды — краски ложатся ровно.', 3000, 9000, 'акварельная бумага блок'), s('w2', '🪥', 'brush', 'Набор кистей для акварели', 'Белка, синтетика и круглая №6 на все случаи.', 3000, 10000, 'кисти для акварели набор')] },
  { interest: 'art', id: 'knit', when: (c) => c.has('craft', 'knit'), make: () => s('k', '🪝', 'yarn', 'Набор крючков или спиц с чехлом', 'Всё для вязания в одной аккуратной упаковке.', 4000, 12000, 'набор крючков для вязания') },
  { interest: 'art', id: 'sew', when: (c) => c.has('craft', 'sew'), make: () => s('se', '🧵', 'spool', 'Нитки мулине и пяльцы', 'Яркая палитра и удобные пяльцы для вышивки.', 2500, 7000, 'нитки мулине набор пяльцы') },
  { interest: 'art', id: 'pottery', when: (c) => c.has('craft', 'pottery'), make: () => s('po', '🪆', 'vase', 'Набор полимерной глины для лепки дома', 'Лепить можно без печи и мастерской.', 4000, 12000, 'полимерная глина набор') },
  { interest: 'art', id: 'calligraphy', when: (c) => c.has('craft', 'calligraphy'), make: () => s('ca', '🔤', 'quill', 'Набор для леттеринга', 'Кисть-ручки и тетрадь для красивых надписей.', 3000, 10000, 'набор для леттеринга') },
  { interest: 'art', id: 'diy', when: (c) => c.has('craft', 'diy'), make: () => s('di', '✂️', 'scissors', 'Набор для творчества своими руками', 'Материалы и инструкция — осталось взять и сделать.', 4000, 12000, 'набор для творчества diy') },
  { interest: 'art', id: 'digital', when: (c) => c.has('craft', 'digital'), make: () => s('dg', '📘', 'book', 'Книга по цифровой иллюстрации', 'Приёмы профессионалов — от эскиза до финального арта.', 4000, 9000, 'книга цифровая иллюстрация') },
  { interest: 'art', id: 'wants', when: (c) => !!c.t('wants'), make: (c) => s('wa', '🎁', 'gift', `Подарок по теме: ${c.t('wants')}`, 'Именно то, чего человеку не хватает.', 3000, 20000, c.t('wants')) },

  // ---------- фото ----------
  { interest: 'photo', id: 'film', when: (c) => c.has('camera', 'film'), make: () => s('f', '📼', 'film-roll', 'Фотоплёнка 35 мм', 'Несколько роликов для плёночных кадров.', 3000, 9000, 'фотопленка 35 мм цветная') },
  { interest: 'photo', id: 'travel', when: (c) => c.has('style', 'travel') && !c.has('prints', 'no'), make: () => s('t', '📔', 'book', 'Фотокнига о путешествии', 'Лучшие снимки поездки в красивом переплёте.', 5000, 15000, 'фотокнига печать') },
  { interest: 'photo', id: 'video', when: (c) => c.has('style', 'video'), make: () => s('v', '🎬', 'microphone', 'Петличный микрофон для видео', 'Чистый звук в роликах и влогах.', 4000, 12000, 'петличный микрофон для телефона') },
  { interest: 'photo', id: 'family', when: (c) => c.has('style', 'family') && !c.has('prints', 'no'), make: () => s('fa', '🪟', 'puzzle', 'Пазл из любимой фотографии', 'Семейный снимок, собранный по кусочкам.', 3000, 9000, 'пазл из фотографии на заказ') },

  // ---------- путешествия ----------
  { interest: 'travel', id: 'mountains', when: (c) => c.has('style', 'mountains'), make: () => s('m', '🥤', 'thermos', 'Термос для горных маршрутов', 'Горячий чай на перевале.', 5000, 15000, 'термос туристический') },
  { interest: 'travel', id: 'camping', when: (c) => c.has('style', 'camping'), make: () => s('c', '⛺', 'tent', 'Туристический коврик-каремат', 'Тепло и удобно на любой земле.', 5000, 15000, 'каремат туристический') },
  { interest: 'travel', id: 'beach', when: (c) => c.has('style', 'beach'), make: () => s('b', '🌊', 'wave', 'Водонепроницаемый чехол для телефона', 'Снимать у воды без страха.', 2000, 6000, 'водонепроницаемый чехол для телефона универсальный') },
  { interest: 'travel', id: 'road', when: (c) => c.has('style', 'road'), make: () => [s('r1', '🚗', 'car', 'Держатель телефона в машину', 'Навигация перед глазами.', 2500, 8000, 'автодержатель для телефона'), s('r2', '🍱', 'lunchbox', 'Термосумка для поездок', 'Еда и напитки остаются свежими.', 6000, 15000, 'термосумка автомобильная')] },
  { interest: 'travel', id: 'abroad', when: (c) => c.has('style', 'abroad'), make: () => [s('a1', '🔌', 'plug', 'Универсальный адаптер для розеток мира', 'Заряжаться можно в любой стране.', 3000, 8000, 'универсальный адаптер для путешествий'), s('a2', '🛂', 'passport', 'Органайзер для документов', 'Паспорт, билеты и карты — в одном месте.', 3000, 8000, 'органайзер для документов путешествие')] },
  {
    interest: 'travel', id: 'dream', when: (c) => !!c.t('dream'),
    make: (c) => [s('d1', '🧭', 'compass', `Путеводитель: ${c.t('dream')}`, 'Планировать мечту приятнее с хорошей книгой.', 3000, 9000, `путеводитель ${c.t('dream')}`), s('d2', '✈️', 'plane', `Сертификат на поездку: ${c.t('dream')}`, 'Первый шаг к мечте — взнос на путешествие.', 10000, 40000, `тур ${c.t('dream')}`, 'experience')],
  },

  // ---------- дом ----------
  { interest: 'home', id: 'workspace', when: (c) => c.has('room', 'workspace'), make: () => s('w', '🔅', 'lamp', 'Настольная лампа с тёплым светом', 'Мягкий свет, который не утомляет глаза.', 6000, 18000, 'настольная лампа теплый свет') },
  { interest: 'home', id: 'living', when: (c) => c.has('room', 'living'), make: () => s('l', '🛏️', 'pillow', 'Декоративные подушки на диван', 'Освежают гостиную без ремонта.', 3000, 9000, 'декоративные подушки на диван') },
  { interest: 'home', id: 'minimal', when: (c) => c.has('style', 'minimal'), make: () => s('mi', '🕰️', 'clock', 'Минималистичные настенные часы', 'Чистые линии и тишина без тиканья.', 5000, 15000, 'настенные часы минимализм бесшумные') },
  { interest: 'home', id: 'loft', when: (c) => c.has('style', 'loft'), make: () => s('lo', '💫', 'bulb', 'Лампа в стиле лофт', 'Тёплый свет и характер в интерьере.', 5000, 15000, 'лампа эдисона лофт') },
  { interest: 'home', id: 'eco', when: (c) => c.has('style', 'eco'), make: () => s('ec', '🪵', 'crate', 'Деревянный органайзер или подставка', 'Натуральное дерево в повседневных мелочах.', 4000, 12000, 'деревянный органайзер') },
  { interest: 'home', id: 'scandi', when: (c) => c.has('style', 'scandi'), make: () => s('sc', '❄️', 'blanket', 'Вязаный плед в скандинавском стиле', 'Светлый и очень тёплый.', 7000, 18000, 'вязаный плед скандинавский') },

  // ---------- гаджеты ----------
  { interest: 'tech', id: 'iphone', when: (c) => c.has('devices', 'iphone') && !c.has('owned', 'wireless'), make: () => s('i', '🧲', 'charger', 'Беспроводная зарядка MagSafe', 'Прикладывается и заряжает — без проводов.', 5000, 15000, 'зарядка magsafe') },
  { interest: 'tech', id: 'android', when: (c) => c.has('devices', 'android'), make: () => s('an', '🚀', 'cable', 'Быстрая зарядка и кабель USB-C', 'Полный заряд за считаные минуты.', 3000, 9000, 'быстрая зарядка usb-c 65w') },
  { interest: 'tech', id: 'laptop', when: (c) => c.has('devices', 'laptop'), make: () => s('la', '🐭', 'mouse', 'Беспроводная мышь', 'Удобная работа и тихие клики.', 5000, 15000, 'беспроводная мышь тихая') },
  { interest: 'tech', id: 'console', when: (c) => c.has('devices', 'console'), make: () => s('co', '🎛️', 'gamepad', 'Станция для зарядки геймпадов', 'Контроллеры всегда заряжены.', 5000, 12000, 'зарядная станция для геймпадов') },
  { interest: 'tech', id: 'smart', when: (c) => c.has('like', 'smart'), make: () => s('sm', '🏠', 'socket', 'Умная розетка с управлением с телефона', 'Включать свет и технику, не вставая с дивана.', 3000, 8000, 'умная розетка wifi') },
  { interest: 'tech', id: 'work', when: (c) => c.has('like', 'work'), make: () => s('wo', '🧰', 'hub', 'USB-C хаб для ноутбука', 'Все порты, которых не хватает.', 5000, 15000, 'usb-c хаб для ноутбука') },

  // ---------- гурман ----------
  { interest: 'food', id: 'spicy', when: (c) => c.has('likes', 'spicy') && !c.has('diet', 'nuts'), make: () => s('sp', '🥫', 'chili', 'Набор острых соусов', 'Для любителей погорячее.', 4000, 10000, 'набор острых соусов подарочный') },
  { interest: 'food', id: 'grill', when: (c) => c.has('likes', 'grill') && !c.has('diet', 'veg'), make: () => s('gr', '🍖', 'skewer', 'Набор для барбекю', 'Шампуры, щипцы и кисть для настоящего гриля.', 6000, 18000, 'набор для барбекю') },
  { interest: 'food', id: 'asian', when: (c) => c.has('likes', 'asian'), make: () => s('as', '🍜', 'noodles', 'Набор азиатских соусов и лапши', 'Домашний ужин как в ресторане.', 4000, 12000, 'набор азиатских соусов подарочный') },
  { interest: 'food', id: 'pro', when: (c) => c.has('cooking', 'pro'), make: () => s('pr', '🍳', 'chef-hat', 'Книга рецептов от шефа', 'Новые техники и идеи для сложных блюд.', 5000, 12000, 'книга рецептов шеф повар') },
  { interest: 'food', id: 'start', when: (c) => c.has('cooking', 'start'), make: () => s('st', '📙', 'book', 'Книга простых рецептов для начинающих', 'Пошаговые блюда, которые точно получатся.', 3000, 8000, 'книга рецептов для начинающих') },

  // ---------- растения ----------
  { interest: 'plants', id: 'desk', when: (c) => c.has('place', 'desk'), make: () => s('d', '🌸', 'plant', 'Мини-растение для рабочего стола', 'Живое пятно рядом с монитором.', 2500, 6000, 'мини суккулент в горшке') },
  { interest: 'plants', id: 'house', when: (c) => c.has('place', 'house'), make: () => s('h', '🧤', 'shovel', 'Набор садовых инструментов', 'Удобные и прочные для дачи и огорода.', 4000, 12000, 'набор садовых инструментов') },
  { interest: 'plants', id: 'new', when: (c) => c.has('exp', 'new'), make: () => s('n', '🚿', 'drop', 'Автополив для растений', 'Не засохнет, даже если забыли полить.', 2000, 5000, 'автополив для комнатных растений') },
  { interest: 'plants', id: 'pro', when: (c) => c.has('exp', 'pro'), make: () => s('pr', '🌳', 'scissors', 'Садовые ножницы и секатор', 'Точная обрезка — здоровые растения.', 4000, 12000, 'секатор садовый') },

  // ---------- забота о себе ----------
  { interest: 'beauty', id: 'citrus', when: (c) => c.has('scent', 'citrus'), make: () => s('ci', '🍊', 'orange', 'Свеча с цитрусовым ароматом', 'Свежий и бодрящий запах.', 3000, 9000, 'свеча цитрус ароматическая') },
  { interest: 'beauty', id: 'wood', when: (c) => c.has('scent', 'wood'), make: () => s('wo', '🌲', 'pine', 'Свеча с запахом хвои и дерева', 'Запах зимнего леса дома.', 3000, 9000, 'свеча хвоя ароматическая') },
  { interest: 'beauty', id: 'vanilla', when: (c) => c.has('scent', 'vanilla'), make: () => s('va', '🍦', 'candle', 'Свеча с запахом ванили', 'Сладкий уютный аромат.', 3000, 9000, 'свеча ваниль ароматическая') },
  { interest: 'beauty', id: 'herbal', when: (c) => c.has('scent', 'herbal'), make: () => s('he', '🌬️', 'leaf', 'Саше или свеча с мятой и травами', 'Лёгкий свежий запах.', 3000, 9000, 'свеча мята травы') },
];

function makeCtx(interest: string, a: InterestAnswers): Ctx {
  const qs = interestQuestions(interest);
  return {
    a,
    t: (q) => answerText(a, q),
    l: (q) => answerList(a, q),
    has: (q, id) => answerList(a, q).includes(id),
    label: (q, id) => qs.find((x) => x.id === q)?.options?.find((o) => o.id === id)?.label ?? id,
  };
}

const clip = (x: string, n: number) => (x.length > n ? x.slice(0, n - 1) + '…' : x);

function toIdea(interest: string, specId: string, sp: Spec, budget: number, currency: string): SuggestedIdea {
  const priceMin = priceIn(sp.min, currency);
  const priceMax = priceIn(sp.max, currency);
  return {
    id: specId,
    interest,
    emoji: sp.emoji,
    title: clip(sp.title, 90),
    why: sp.why,
    priceMin,
    priceMax: budget > 0 ? Math.min(priceMax, budget) : priceMax,
    searchQuery: clip(sp.q, 80),
    kind: sp.kind ?? 'thing',
    specific: true,
    links: { kaspi: kaspiSearch(clip(sp.q, 80)), wildberries: wildberriesSearch(clip(sp.q, 80)) },
  };
}

/** Идеи по ответам опросника (только шаблоны). */
export function templateIdeas(opts: { interests: string[]; details: InterestDetails; budget: number; currency?: string; dontGift?: string; kind?: GiftKind | 'any' }): SuggestedIdea[] {
  const { details, budget, currency = 'KZT', dontGift = '', kind = 'any' } = opts;
  const order = [...new Set([...opts.interests, ...Object.keys(details)])];
  const out: SuggestedIdea[] = [];
  for (const interest of order) {
    const a = details[interest];
    if (!a || !Object.keys(a).length) continue;
    const ctx = makeCtx(interest, a);
    let n = 0;
    for (const tpl of TEMPLATES) {
      if (tpl.interest !== interest || !tpl.when(ctx)) continue;
      const specs = tpl.make(ctx);
      for (const sp of Array.isArray(specs) ? specs : [specs]) {
        const idea = toIdea(interest, `tpl:${interest}:${tpl.id}:${sp.key}`, sp, budget, currency);
        if (kind !== 'any' && idea.kind !== kind) continue;
        if (budget > 0 && idea.priceMin > budget) continue;
        if (isInappropriateIdea(idea.title, idea.searchQuery, idea.why)) continue;
        if (isBanned(`${idea.title} ${idea.searchQuery}`, dontGift)) continue;
        out.push(idea);
        if (++n >= 4) break;
      }
      if (n >= 4) break;
    }
  }
  return out;
}

export type SuggestOptions = {
  interests: string[];
  details?: InterestDetails;
  budget: number;
  currency?: string;
  dontGift?: string;
  kind?: GiftKind | 'any';
  limit?: number;
  /** Идеи из базы (gift_ideas); по умолчанию — встроенный список. */
  pool?: GiftCategory[];
};

/**
 * Итоговая подборка: сначала идеи по ответам («Виниловая пластинка Queen»), затем базовые идеи интересов
 * с учётом ответов (скрыто то, что уже есть; подняты подходящие). Дубликаты по поисковому запросу убираются.
 */
export function suggestIdeas(opts: SuggestOptions): SuggestedIdea[] {
  const { interests, details = {}, budget, currency = 'KZT', dontGift = '', kind = 'any', limit = 12, pool = CATEGORIES } = opts;
  const all = [...new Set([...interests, ...Object.keys(details)])];
  const specific = templateIdeas({ interests: all, details, budget, currency, dontGift, kind });
  const base = recommend({ interests: all, budget, currency, dontGift, kind, limit: 100, perCategory: 3, details, pool });
  const seen = new Set(specific.map((i) => i.searchQuery.toLowerCase()));
  const generic: SuggestedIdea[] = [];
  for (const r of base) {
    // только выбранные интересы: ролл для мышц человеку, выбравшему музыку и кофе, не нужен
    if (all.length && !all.includes(r.category.id)) continue;
    if (isInappropriateIdea(r.title, r.q, r.why)) continue;
    const q = r.q.toLowerCase();
    if (seen.has(q)) continue;
    seen.add(q);
    generic.push({
      id: r.id, interest: r.category.id, emoji: r.emoji, title: r.title, why: r.why, priceMin: r.priceMin, priceMax: r.priceMax,
      searchQuery: r.q, kind: r.kind, specific: false, links: { kaspi: kaspiSearch(r.q), wildberries: wildberriesSearch(r.q) },
    });
  }
  return [...specific, ...generic].slice(0, limit);
}

/** Все значки шаблонов (для проверки, что у каждой идеи свой). */
export function templateEmojis(): string[] {
  const all: Ctx = { a: {}, t: () => 'X', l: () => ['x', 'y'], has: () => true, label: (_q, id) => id };
  return TEMPLATES.flatMap((t) => {
    const specs = t.make(all);
    return (Array.isArray(specs) ? specs : [specs]).map((x) => x.emoji);
  });
}

/** Значки (ключи ideaIcons) всех шаблонов вместе с интересом: внутри одного интереса ключи не повторяются. */
export function templateIcons(): { interest: string; id: string; icon: string }[] {
  const all: Ctx = { a: {}, t: () => 'X', l: () => ['x', 'y'], has: () => true, label: (_q, id) => id };
  return TEMPLATES.flatMap((t) => {
    const specs = t.make(all);
    return (Array.isArray(specs) ? specs : [specs]).map((x) => ({ interest: t.interest, id: `${t.id}:${x.key}`, icon: x.icon }));
  });
}
