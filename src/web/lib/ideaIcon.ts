// Подбор значка идеи по названию, хеш-тинт и поворот (DESIGN-BRIEF, 4.3). Чистый TS без React: годится и для тестов.

/** Ключи набора значков (рисунки — в components/ideaIcons.tsx, там же проверка полноты по типу). */
export const IDEA_ICON_KEYS = [
  'mug', 'teapot', 'coffee-beans', 'french-press', 'book', 'books-stack', 'notebook', 'pen', 'brush', 'palette', 'yarn', 'camera',
  'headphones', 'gamepad', 'dice', 'puzzle', 'speaker', 'powerbank', 'cable', 'lamp', 'candle', 'blanket', 'plant', 'socks', 'scarf',
  'mittens', 'hat', 'perfume', 'cream', 'soap', 'chocolate', 'cookie', 'honey', 'wine-glass', 'ticket', 'theater-mask', 'map',
  'backpack', 'watch', 'wallet', 'keychain', 'frame', 'vinyl', 'star', 'gift',
  // дополнительные
  'cd', 'note', 'guitar', 'microphone', 'cezve', 'box', 'leaf', 'flower', 'joystick', 'card', 'mouse', 'phone', 'trophy', 'chess',
  'cube', 'medal', 'flag', 'bottle', 'lotus', 'bicycle', 'goggles', 'snowflake', 'flame', 'thermos', 'pole', 'chalk', 'duffel',
  'target', 'spool', 'vase', 'quill', 'scissors', 'film-roll', 'tent', 'wave', 'car', 'lunchbox', 'plug', 'passport', 'compass',
  'plane', 'pillow', 'clock', 'bulb', 'crate', 'charger', 'socket', 'hub', 'chili', 'skewer', 'noodles', 'chef-hat', 'shovel',
  'drop', 'orange', 'pine', 'grinder', 'dripper', 'scales', 'mortarboard', 'book-open', 'tablet', 'bookmark', 'cards', 'brick',
  'key', 'band', 'rope', 'suitcase', 'headlamp', 'tag', 'mountain', 'moon', 'garland', 'towel', 'pencil', 'laptop', 'cheese',
  'nuts', 'candy', 'knife', 'cactus', 'sun', 'jar', 'tripod', 'lens', 'sdcard', 'roller',
] as const;

export type IdeaIconKey = (typeof IDEA_ICON_KEYS)[number];
/** Результат подбора: ключ значка или `letter` — буква-марка (последний запасной вариант). */
export type IdeaIconPick = IdeaIconKey | 'letter';

const KEY_SET: ReadonlySet<string> = new Set(IDEA_ICON_KEYS);
export const isIdeaIconKey = (x: string): x is IdeaIconKey => KEY_SET.has(x);

/** Значок категории (id категорий из shared/gifts.ts). */
export const CATEGORY_ICON: Record<string, IdeaIconKey> = {
  coffee: 'coffee-beans', books: 'book', games: 'gamepad', sport: 'medal', travel: 'backpack', home: 'blanket', art: 'palette',
  music: 'headphones', tech: 'powerbank', food: 'honey', plants: 'plant', beauty: 'cream', photo: 'camera',
};

const W = '(?<![\\p{L}\\d])';
const r = (src: string, key: IdeaIconKey): [RegExp, IdeaIconKey] => [new RegExp(`${W}(?:${src})`, 'iu'), key];

/** Корни → ключ. Порядок важен: конкретное выше общего («кофемолка» раньше «кофе»); первое совпадение побеждает. */
export const ICON_RULES: [RegExp, IdeaIconKey][] = [
  // сначала самые конкретные формулировки: они должны перебить общие корни («кофейные весы» — весы, не кофе)
  r('кофемолк', 'grinder'),
  r('гейзерн|мока', 'cezve'),
  r('турк|джезв', 'cezve'),
  r('воронк|пуровер|v60|кемекс|chemex', 'dripper'),
  r('пресс|аэропресс|заварник', 'french-press'),
  r('весы|весов', 'scales'),
  r('керамик|глин|ваз', 'vase'),
  r('кулинар|повар', 'chef-hat'),
  r('горы|горах|гор\\S* маршрут|экскурс|поездк', 'mountain'),
  r('подогревател', 'flame'),
  r('чемодан', 'suitcase'),
  r('органайзер', 'crate'),
  r('трекер|брелок', 'keychain'),
  r('конверт\\S* и подставк', 'books-stack'),
  r('умн\\S* лампа|лампочк', 'bulb'),
  r('кольцев', 'sun'),
  r('светоотраж', 'bulb'),
  r('чистк', 'brush'),
  r('печат', 'books-stack'),
  r('мастер-класс|каппинг|курс|урок', 'mortarboard'),
  r('сертификат', 'card'),
  // кофе и чай
  r('гайвань|чашк|чашек|кружк|кружек|термокружк', 'mug'),
  r('чайник|чаёв|чаев|улун|пуэр|травян\\S* чай|чай', 'teapot'),
  r('кофе|зёрн|зерн', 'coffee-beans'),
  // книги и бумага
  r('аудиокниг', 'headphones'),
  r('электронн\\S* книг|ридер|kindle|планшет', 'tablet'),
  r('закладк', 'bookmark'),
  r('подставк\\S* для книг', 'book-open'),
  r('прищеп\\S* для чтения|лампа|лампы|ночник|светильник|торшер', 'lamp'),
  r('блокнот|ежедневник|дневник|скетчбук|тетрад', 'notebook'),
  r('перьев|чернил', 'quill'),
  r('карандаш', 'pencil'),
  r('ручк|каллиграф|маркер|линер', 'pen'),
  r('книг|роман|энциклопед|комикс|артбук|путеводител', 'book'),
  // творчество
  r('кист|акварел|красок|рисов', 'brush'),
  r('палитр|живопис', 'palette'),
  r('пряж|вязан|спиц|крючк', 'yarn'),
  r('вышив|мулине|нитки|пяльц', 'spool'),
  r('ножниц|секатор', 'scissors'),
  // фото
  r('пленк|плёнк|instax|картридж', 'film-roll'),
  r('штатив', 'tripod'),
  r('объектив|линз', 'lens'),
  r('карта памяти|sd', 'sdcard'),
  r('фотоаппарат|камер|фотосесс', 'camera'),
  r('рамк|фото|альбом|постер|картин', 'frame'),
  // техника и музыка
  r('наушник', 'headphones'),
  r('колонк', 'speaker'),
  r('микрофон|караоке', 'microphone'),
  r('струн|гитар|медиатор', 'guitar'),
  r('тюнер', 'watch'),
  r('пластин|винил|проигрыватель', 'vinyl'),
  r('подписк\\S* на музык|музык', 'note'),
  r('билет|концерт|театр|абонемент', 'ticket'),
  r('геймпад|джойстик|контроллер', 'gamepad'),
  r('настольн\\S* игр|кост|шахмат', 'dice'),
  r('карточн|карты для игры', 'cards'),
  r('lego|лего|конструктор', 'brick'),
  r('пазл', 'puzzle'),
  r('головоломк|кубик', 'cube'),
  r('квест|ключ', 'key'),
  r('steam|playstation|xbox|подарочн\\S* карт|карта пополнения|сертификат', 'card'),
  r('пауэрбанк|powerbank|power bank|аккумулятор', 'powerbank'),
  r('кабел|провод', 'cable'),
  r('зарядк|зарядн', 'charger'),
  r('ноутбук|подставк', 'laptop'),
  r('лампочк|умн\\S* лампа', 'bulb'),
  r('розетк', 'socket'),
  r('мышь|мышк', 'mouse'),
  // дом и уют
  r('плед|одеял', 'blanket'),
  r('подушк', 'pillow'),
  r('носк', 'socks'),
  r('шарф', 'scarf'),
  r('варежк|перчат', 'mittens'),
  r('шапк|шляп', 'hat'),
  r('свеч', 'candle'),
  r('гирлянд|фонарик', 'garland'),
  r('полотен', 'towel'),
  r('аромадиффузор|диффузор|парфюм|духи', 'perfume'),
  r('часы|часов', 'clock'),
  // забота о себе
  r('крем|руки|рук|бальзам', 'cream'),
  r('мыл', 'soap'),
  r('маска для сна|ночн', 'moon'),
  r('увлажнител', 'drop'),
  // еда
  r('шоколад|конфет', 'chocolate'),
  r('печень|пряник|выпечк', 'cookie'),
  r('мёд|мед' + '(?![\\p{L}])', 'honey'),
  r('сыр', 'cheese'),
  r('орех|сухофрукт', 'nuts'),
  r('сладост|леденц', 'candy'),
  r('специ|соус|перец|острых', 'chili'),
  r('нож', 'knife'),
  r('вино|бокал', 'wine-glass'),
  r('лапш', 'noodles'),
  r('барбекю|шампур|гриль', 'skewer'),
  // растения
  r('кактус|суккулент', 'cactus'),
  r('фитолампа|кольцев', 'sun'),
  r('флорариум', 'jar'),
  r('микрозелен|трав', 'leaf'),
  r('цветок|цветы|букет', 'flower'),
  r('растени|кашпо|горшк', 'plant'),
  r('лопат|совок|садов', 'shovel'),
  // путешествия
  r('рюкзак', 'backpack'),
  r('налобн', 'headlamp'),
  r('бирк|ремешок для багажа', 'tag'),
  r('скретч|карта мира|атлас|глобус', 'map'),
  r('термос|термобутыл', 'thermos'),
  r('палатк|каремат', 'tent'),
  r('паспорт|документ', 'passport'),
  r('самолёт|самолет|авиа', 'plane'),
  r('компас', 'compass'),
  // спорт
  r('кошелёк|кошелек|портмоне', 'wallet'),
  r('браслет', 'watch'),
  r('бутылк|шейкер|фляг', 'bottle'),
  r('резин|эспандер', 'band'),
  r('коврик|йог', 'lotus'),
  r('ролл', 'roller'),
  r('скакалк', 'rope'),
  r('сумк', 'duffel'),
  r('велосипед|велофонар', 'bicycle'),
  r('плаван|бассейн|очки для', 'goggles'),
  r('лыж|ски-пасс|снежн', 'snowflake'),
  r('грелк', 'flame'),
  r('палки|трекинг', 'pole'),
  r('магнези|скалолаз|скалодром', 'chalk'),
  r('забег|финиш', 'flag'),
  r('мишен|дартс', 'target'),
  r('кубок|трофе', 'trophy'),
  r('звезд', 'star'),
  r('подарок|набор', 'gift'),
];

/**
 * Значок идеи по названию. Первое совпадение корня побеждает; нет совпадения — значок категории, если он ещё не занят
 * на этом экране (`taken`); затем `gift`; затем буква-марка (`letter`).
 */
export function pickIdeaIcon(title: string, category?: string, taken?: ReadonlySet<string>): IdeaIconPick {
  const t = title.toLowerCase();
  for (const [re, key] of ICON_RULES) if (re.test(t)) return key;
  const cat = category ? CATEGORY_ICON[category] : undefined;
  if (cat && !taken?.has(cat)) return cat;
  if (!taken?.has('gift')) return 'gift';
  return 'letter';
}

/** FNV-1a, 32 бита. */
export function fnv1a(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** Тинт по хешу названия: весь цветовой круг; подложка смешивается с бумагой, поэтому всегда пастельная. */
export function ideaTint(title: string): string {
  return `hsl(${fnv1a(title) % 360} 45% 55%)`;
}

/** Фон подложки значка: тинт 22% + бумага, контраст обводки ≥10:1 на любом оттенке. */
export function ideaBadgeBg(title: string): string {
  return `color-mix(in srgb, ${ideaTint(title)} 22%, #fffaf0)`;
}

/** Поворот значка от −4° до 4°. */
export function ideaRotation(title: string): number {
  return ((fnv1a(title) >>> 8) % 9) - 4;
}

/** Первая буква названия для буквы-марки (без кавычек и знаков). */
export function ideaLetter(title: string): string {
  const m = title.match(/[\p{L}\d]/u);
  return (m ? m[0] : '·').toUpperCase();
}
