// Умный опросник: уточняющие вопросы по каждому интересу (id интереса = id категории из gifts.ts).
// Ответы хранятся у получателя структурно (interestDetails) и видны его Санте вместе с вишлистом; по ним шаблоны в ideaTemplates.ts
// строят конкретные идеи («Виниловая пластинка Queen»). Без ИИ: всё детерминировано и живёт в коде.
import { z } from 'zod';

export type QuestionType = 'chips' | 'text' | 'choice';
export type QuestionOption = { id: string; label: string };
export type InterestQuestion = {
  id: string;
  /** chips — можно выбрать несколько; choice — один вариант; text — короткий свободный ответ (до 120 знаков). */
  type: QuestionType;
  label: string;
  placeholder?: string;
  options?: QuestionOption[];
};

export const ANSWER_MAX = 120;
export const CHIPS_MAX = 20;
export const INTERESTS_MAX = 20;

const o = (id: string, label: string): QuestionOption => ({ id, label });
const chips = (id: string, label: string, options: QuestionOption[]): InterestQuestion => ({ id, type: 'chips', label, options });
const choice = (id: string, label: string, options: QuestionOption[]): InterestQuestion => ({ id, type: 'choice', label, options });
const text = (id: string, label: string, placeholder: string): InterestQuestion => ({ id, type: 'text', label, placeholder });

export const INTEREST_QUESTIONS: Record<string, InterestQuestion[]> = {
  music: [
    text('artist', 'Любимая группа или исполнитель', 'Например, Queen или Skofka'),
    chips('genres', 'Какие жанры нравятся', [
      o('rock', 'Рок'), o('pop', 'Поп'), o('hiphop', 'Хип-хоп'), o('electronic', 'Электроника'), o('jazz', 'Джаз'),
      o('classical', 'Классика'), o('indie', 'Инди'), o('metal', 'Метал'), o('kz', 'Казахская музыка'),
    ]),
    chips('format', 'Что приятнее получить', [
      o('vinyl', 'Винил'), o('audio', 'Наушники и колонки'), o('merch', 'Мерч'), o('concerts', 'Концерты'),
    ]),
    chips('owned', 'Что уже есть', [
      o('player', 'Проигрыватель винила'), o('headphones', 'Хорошие наушники'), o('speaker', 'Колонка'), o('instrument', 'Музыкальный инструмент'),
    ]),
  ],
  coffee: [
    chips('brew', 'Как заваривает', [
      o('espresso', 'Кофемашина или рожковая'), o('pourover', 'Воронка / пуровер'), o('turka', 'Турка'), o('press', 'Френч-пресс или аэропресс'),
      o('capsule', 'Капсулы или растворимый'),
    ]),
    choice('drink', 'Чай или кофе', [o('coffee', 'Кофе'), o('tea', 'Чай'), o('both', 'И то и другое')]),
    chips('taste', 'Что любит', [o('dark', 'Тёмная обжарка'), o('light', 'Светлая, кислинка'), o('milk', 'С молоком'), o('green', 'Зелёный и улуны'), o('black', 'Чёрный и пуэр'), o('herbal', 'Травяной')]),
    chips('owned', 'Что уже есть', [o('grinder', 'Кофемолка'), o('scales', 'Весы'), o('kettle', 'Чайник с носиком'), o('teaware', 'Чайная посуда')]),
  ],
  books: [
    chips('genres', 'Любимые жанры', [
      o('fantasy', 'Фэнтези'), o('scifi', 'Фантастика'), o('detective', 'Детективы'), o('classic', 'Классика'), o('nonfiction', 'Нон-фикшн'),
      o('psychology', 'Психология'), o('business', 'Бизнес'), o('history', 'История'), o('comics', 'Комиксы и манга'), o('poetry', 'Поэзия'),
    ]),
    text('author', 'Любимый автор', 'Например, Стивен Кинг или Абай'),
    choice('medium', 'Как читает', [o('paper', 'Бумажные'), o('ebook', 'Электронные'), o('audio', 'Слушает аудиокниги')]),
  ],
  games: [
    chips('platform', 'На чём играет', [o('pc', 'ПК'), o('ps', 'PlayStation'), o('xbox', 'Xbox'), o('switch', 'Nintendo Switch'), o('mobile', 'Телефон'), o('none', 'Не играет в видеоигры')]),
    text('favorite', 'Любимая игра или серия', 'Например, Zelda или Dota'),
    chips('board', 'Настольные игры', [o('party', 'Для вечеринки'), o('strategy', 'Стратегии'), o('coop', 'Кооперативные'), o('cards', 'Карточные'), o('logic', 'Головоломки и пазлы'), o('none', 'Не играет в настолки')]),
  ],
  sport: [
    chips('kind', 'Каким спортом занимается', [
      o('run', 'Бег'), o('gym', 'Зал и силовые'), o('yoga', 'Йога и растяжка'), o('cycling', 'Велосипед'), o('swim', 'Плавание'),
      o('ski', 'Лыжи и сноуборд'), o('team', 'Командные игры'), o('climb', 'Скалолазание'), o('hike', 'Походы'), o('martial', 'Единоборства'),
    ]),
    choice('level', 'Уровень', [o('start', 'Только начинает'), o('amateur', 'Любитель'), o('pro', 'Серьёзно, с опытом')]),
    text('other', 'Что-то ещё или любимая команда', 'Например, теннис или Барселона'),
  ],
  art: [
    chips('craft', 'Чем занимается', [
      o('drawing', 'Рисует'), o('watercolor', 'Акварель и живопись'), o('knit', 'Вяжет'), o('sew', 'Шьёт и вышивает'), o('pottery', 'Керамика'),
      o('calligraphy', 'Каллиграфия и леттеринг'), o('diy', 'Поделки и DIY'), o('digital', 'Цифровой рисунок'),
    ]),
    choice('level', 'Уровень', [o('start', 'Новичок'), o('hobby', 'Занимается для себя'), o('pro', 'Почти профессионал')]),
    text('wants', 'Чего не хватает или что хочет попробовать', 'Например, скетчбук или гончарный круг'),
  ],
  photo: [
    choice('camera', 'Чем снимает', [o('phone', 'Только телефон'), o('instant', 'Моментальная камера'), o('digital', 'Зеркалка или беспроводная'), o('film', 'Плёночная камера'), o('none', 'Почти не снимает')]),
    chips('style', 'Что снимает', [o('portrait', 'Портреты'), o('travel', 'Путешествия'), o('video', 'Видео и влоги'), o('street', 'Город'), o('nature', 'Природа'), o('family', 'Семья и друзья')]),
    choice('prints', 'Печатает ли снимки', [o('yes', 'Да, любит бумажные'), o('no', 'Нет, всё в телефоне')]),
  ],
  travel: [
    chips('style', 'Как путешествует', [o('mountains', 'Горы и походы'), o('city', 'Города'), o('beach', 'Море'), o('camping', 'Кемпинг'), o('road', 'На машине'), o('abroad', 'Заграницу')]),
    choice('freq', 'Как часто', [o('rare', 'Пару раз в год'), o('often', 'Каждый месяц'), o('dream', 'Мечтает, но пока не получается')]),
    text('dream', 'Куда мечтает поехать', 'Например, Кольсай или Япония'),
  ],
  home: [
    chips('style', 'Какой уют нравится', [o('cozy', 'Тёплый и мягкий'), o('minimal', 'Минимализм'), o('scandi', 'Светлый, скандинавский'), o('loft', 'Лофт'), o('eco', 'Натуральное и дерево')]),
    chips('room', 'Что хочется обновить', [o('living', 'Гостиная'), o('bedroom', 'Спальня'), o('kitchen', 'Кухня'), o('workspace', 'Рабочее место')]),
    choice('winter', 'Что про зиму', [o('light', 'Любит огоньки и гирлянды'), o('warm', 'Главное — тепло'), o('calm', 'Спокойный декор без блёсток')]),
  ],
  tech: [
    chips('devices', 'Чем пользуется', [o('iphone', 'iPhone'), o('android', 'Android'), o('laptop', 'Ноутбук'), o('tablet', 'Планшет'), o('watch', 'Умные часы'), o('console', 'Консоль')]),
    chips('like', 'Что нравится', [o('smart', 'Умный дом'), o('audio', 'Звук'), o('work', 'Рабочий стол'), o('travel', 'Гаджеты в дорогу'), o('gaming', 'Игровые аксессуары')]),
    chips('owned', 'Что уже есть', [o('powerbank', 'Пауэрбанк'), o('wireless', 'Беспроводная зарядка'), o('stand', 'Подставка'), o('tracker', 'Трекер для ключей')]),
  ],
  food: [
    chips('likes', 'Что любит', [o('sweet', 'Сладкое'), o('cheese', 'Сыр и закуски'), o('spicy', 'Острое и специи'), o('baking', 'Выпечка'), o('grill', 'Гриль и мясо'), o('asian', 'Азиатская кухня'), o('kz', 'Национальная кухня')]),
    choice('cooking', 'Как с готовкой', [o('start', 'Только учится'), o('home', 'Готовит для себя и семьи'), o('pro', 'Любит сложные рецепты'), o('none', 'Почти не готовит')]),
    chips('diet', 'Ограничения', [o('nosugar', 'Без сахара'), o('veg', 'Вегетарианец'), o('lactose', 'Без лактозы'), o('nuts', 'Аллергия на орехи'), o('none', 'Нет')]),
  ],
  plants: [
    choice('place', 'Где будут растения', [o('flat', 'Квартира'), o('house', 'Дом или дача'), o('desk', 'Рабочий стол')]),
    choice('light', 'Света в доме', [o('lots', 'Много'), o('some', 'Умеренно'), o('little', 'Мало')]),
    choice('exp', 'Опыт', [o('new', 'Растения быстро гибнут'), o('ok', 'Ухаживает без проблем'), o('pro', 'Настоящий садовод')]),
  ],
  beauty: [
    chips('relax', 'Как отдыхает', [o('bath', 'Тёплый вечер дома'), o('sleep', 'Хороший сон'), o('scent', 'Приятные ароматы'), o('hands', 'Уход за руками зимой')]),
    chips('scent', 'Какие ароматы нравятся', [o('citrus', 'Цитрус'), o('wood', 'Дерево и хвоя'), o('vanilla', 'Ваниль и сладкие'), o('herbal', 'Травы и мята'), o('none', 'Без запаха')]),
  ],
};

export const interestQuestions = (interestId: string): InterestQuestion[] => INTEREST_QUESTIONS[interestId] ?? [];

// ---------- ответы ----------
export type AnswerValue = string | string[];
export type InterestAnswers = Record<string, AnswerValue>;
export type InterestDetails = Record<string, InterestAnswers>;

/** Форма ответа для zod: размеры и числа ключей; смысл (известные вопросы и варианты) проверяет cleanInterestDetails. */
export const InterestDetailsSchema = z
  .record(
    z.string().min(1).max(40),
    z.record(z.string().min(1).max(40), z.union([z.string().trim().max(ANSWER_MAX), z.array(z.string().trim().max(ANSWER_MAX)).max(CHIPS_MAX)])),
  )
  .refine((v) => Object.keys(v).length <= INTERESTS_MAX, `Не больше ${INTERESTS_MAX} интересов`);

const oneLine = (s: string) => s.replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, ANSWER_MAX);

/**
 * Приводит ответы к известным вопросам: неизвестные интересы, вопросы и варианты молча отбрасываются (старый или новый клиент не ломается),
 * текст чистится от управляющих символов, пустое не хранится. Интерес без ответов остаётся пустым объектом — это «интерес выбран».
 */
export function cleanInterestDetails(input: unknown): InterestDetails {
  const out: InterestDetails = {};
  if (!input || typeof input !== 'object') return out;
  for (const [interestId, raw] of Object.entries(input as Record<string, unknown>)) {
    const qs = INTEREST_QUESTIONS[interestId];
    if (!qs || !raw || typeof raw !== 'object') continue;
    const answers: InterestAnswers = {};
    for (const q of qs) {
      const v = (raw as Record<string, unknown>)[q.id];
      if (v === undefined || v === null) continue;
      if (q.type === 'text') {
        const s = typeof v === 'string' ? oneLine(v) : '';
        if (s) answers[q.id] = s;
      } else {
        const ids = new Set(q.options!.map((x) => x.id));
        if (q.type === 'choice') {
          if (typeof v === 'string' && ids.has(v)) answers[q.id] = v;
        } else if (Array.isArray(v)) {
          const picked = [...new Set(v.filter((x): x is string => typeof x === 'string' && ids.has(x)))];
          if (picked.length) answers[q.id] = picked;
        }
      }
    }
    out[interestId] = answers;
  }
  return out;
}

/** Ответ как список id (для chips) или одно значение (choice/text) — удобно в шаблонах. */
export const answerList = (a: InterestAnswers | undefined, q: string): string[] => {
  const v = a?.[q];
  return v === undefined ? [] : Array.isArray(v) ? v : [v];
};
export const answerText = (a: InterestAnswers | undefined, q: string): string => {
  const v = a?.[q];
  return typeof v === 'string' ? v : '';
};

/** Подписи ответов для показа Санте: «Любимая группа или исполнитель: Queen». */
export function describeAnswers(interestId: string, answers: InterestAnswers | undefined): { question: string; answer: string }[] {
  const out: { question: string; answer: string }[] = [];
  for (const q of interestQuestions(interestId)) {
    const v = answers?.[q.id];
    if (v === undefined) continue;
    const label = (id: string) => q.options?.find((x) => x.id === id)?.label ?? id;
    const answer = Array.isArray(v) ? v.map(label).join(', ') : q.type === 'text' ? v : label(v);
    if (answer) out.push({ question: q.label, answer });
  }
  return out;
}
