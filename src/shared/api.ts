// Единый контракт между фронтом и бэком. Меняется только вместе на обеих сторонах.
import { z } from 'zod';
import { ANSWER_MAX, CHIPS_MAX, INTERESTS_MAX } from './quiz.js';
import { ASBOT_PARAM, BOTS_MAX, CATALOG_MAX_IMPORT, INVITES_MAX } from './limits.js';
export { ASBOT_PARAM, BOTS_MAX, CATALOG_MAX_IMPORT, INVITES_MAX };

// Умный опросник (вопросы по интересам, ответы, шаблоны идей) и скрытие имён в чате живут в отдельных модулях — фронт импортирует их напрямую:
//   shared/quiz.ts            INTEREST_QUESTIONS, interestQuestions(id), cleanInterestDetails, describeAnswers
//   shared/ideaTemplates.ts   suggestIdeas(...) — те же идеи, что отдаёт POST /api/ideas, но офлайн (из встроенного списка)
//   shared/gifts.ts           CATEGORIES (у каждой идеи свой emoji), recommend(...), isInappropriateIdea, kaspiSearch, wildberriesSearch
//   shared/redact.ts          redactIdentity — на сервере; на клиенте можно для подсказки «имя будет скрыто» (или POST /chat/preview)
//   shared/time.ts            defaultRevealAt, zonedTimeToUtc — предпросмотр времени раскрытия
export type { InterestQuestion, QuestionOption, QuestionType, InterestAnswers, AnswerValue } from './quiz.js';
export type { SuggestedIdea } from './ideaTemplates.js';


// ---------- примитивы ----------
export const httpUrl = z
  .string()
  .trim()
  .max(2000)
  .refine((v) => {
    try {
      const u = new URL(v);
      // адрес вида https://google.com@evil.com выглядит как один сайт, а ведёт на другой; пробелы и кавычки в ссылке — тоже мусор
      if (u.username || u.password || /[\s"'<>]/.test(v)) return false;
      return u.protocol === 'http:' || u.protocol === 'https:';
    } catch {
      return false;
    }
  }, 'Ссылка должна начинаться с http:// или https://');

export const AVATARS = [
  'santa', 'elf', 'reindeer', 'snowman', 'penguin', 'bear',
  'fox', 'owl', 'gingerbread', 'star', 'tree', 'gift',
] as const;
export const avatar = z.enum(AVATARS);
export type Avatar = z.infer<typeof avatar>;

export const name = z.string().trim().min(1, 'Введите имя').max(40);
export const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Дата в формате ГГГГ-ММ-ДД')
  .refine((v) => {
    const [y, m, d] = v.split('-').map(Number);
    const t = new Date(Date.UTC(y, m - 1, d));
    return y >= 1900 && t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
  }, 'Такой даты не существует');

export const ErrorCode = z.enum([
  'unauthorized', 'not_found', 'forbidden', 'validation', 'draw_impossible',
  'already_drawn', 'too_few_members', 'rate_limited', 'conflict', 'not_revealed', 'internal',
]);
export type ErrorCode = z.infer<typeof ErrorCode>;
export type ApiError = { error: { code: ErrorCode; message: string; details?: unknown } };

// ---------- пользователь ----------
export const Lang = z.enum(['ru', 'kk', 'en']);
export type Lang = z.infer<typeof Lang>;

export const Me = z.object({
  id: z.string(),
  name: z.string(),
  avatar,
  telegramLinked: z.boolean(),
  isDemo: z.boolean(),
  /** Куратор каталога подарков (id в env CURATOR_USER_IDS): видит очередь модерации и пакетную загрузку. */
  isCurator: z.boolean(),
  /** вход по почте и паролю (у демо- и мок-аккаунтов пароля нет — смены пароля в профиле им не показываем) */
  hasPassword: z.boolean(),
  /** язык интерфейса: на нём приходят уведомления и Telegram */
  lang: Lang,
});
export type Me = z.infer<typeof Me>;

export const MockUser = z.object({ id: z.string(), name: z.string(), avatar });
export type MockUser = z.infer<typeof MockUser>;

export const MockLoginInput = z.object({ userId: z.string().uuid() });
/** lang — язык интерфейса на устройстве: гость «Попробовать за минуту» не должен переключать EN/KZ-интерфейс на русский. */
export const MockRegisterInput = z.object({ name, avatar, lang: Lang.optional() });
export const email = z.string().trim().toLowerCase().max(200).regex(/^[^\s@]+@[^\s@]+$/, 'Введите почту');
export const password = z.string().min(8, 'Пароль — минимум 8 символов').max(200);
export const RegisterInput = z.object({ email, password, name, avatar });
export const LoginInput = z.object({ email, password: z.string().min(1).max(200) });
export type RegisterInput = z.infer<typeof RegisterInput>;
export type LoginInput = z.infer<typeof LoginInput>;
export const ChangePasswordInput = z.object({ current: z.string().min(1, 'Введите текущий пароль').max(200), password });
export const ResetRequestInput = z.object({ email });
export const ResetConfirmInput = z.object({ email, code: z.string().trim().regex(/^\d{6}$/, 'Код — 6 цифр'), password });

export const AuthConfig = z.object({ mock: z.boolean(), password: z.boolean() });
export type AuthConfig = z.infer<typeof AuthConfig>;

export const PatchMeInput = z.object({ name: name.optional(), avatar: avatar.optional(), lang: Lang.optional() });

// ---------- группы ----------
export const GroupStatus = z.enum(['open', 'drawn', 'revealed']);
export type GroupStatus = z.infer<typeof GroupStatus>;

export const GroupInput = z
  .object({
    name: z.string().trim().min(1, 'Введите название').max(60),
    budget: z.number().int().min(0).max(100_000_000),
    /** Только тенге: любое присланное значение (старые клиенты шлют RUB/USD/EUR) принимается и сохраняется как KZT. */
    currency: z.unknown().transform(() => 'KZT' as const).default('KZT'),
    drawAt: z.string().datetime({ offset: true }),
    exchangeDate: isoDate,
    tz: z.string().min(1).max(64).default('Asia/Almaty'),
    autoDraw: z.boolean().default(false),
    /** Когда раскрыть ВСЕ пары сразу (ISO с поясом). Не передали или null — по умолчанию 12:00 в день вручения по поясу группы. */
    revealAt: z.string().datetime({ offset: true }).nullable().optional(),
  });
export type GroupInput = z.infer<typeof GroupInput>;

export const PatchGroupInput = z.object({
  name: z.string().trim().min(1).max(60).optional(),
  budget: z.number().int().min(0).max(100_000_000).optional(),
  drawAt: z.string().datetime({ offset: true }).optional(),
  exchangeDate: isoDate.optional(),
  autoDraw: z.boolean().optional(),
  /** Менять можно до раскрытия (в любом статусе open/drawn). null — вернуть значение по умолчанию (12:00 дня вручения). Не раньше «сейчас» и не раньше жеребьёвки. */
  revealAt: z.string().datetime({ offset: true }).nullable().optional(),
});

export const Group = z.object({
  id: z.string(),
  name: z.string(),
  budget: z.number(),
  currency: z.string(),
  drawAt: z.string(),
  exchangeDate: z.string(),
  tz: z.string(),
  autoDraw: z.boolean(),
  /** Действующее время раскрытия всех пар (ISO UTC): выбранное организатором или 12:00 дня вручения по поясу группы. */
  revealAt: z.string(),
  /** true — организатор выбрал время сам; false — действует значение по умолчанию (следует за датой вручения). */
  revealAtCustom: z.boolean(),
  inviteCode: z.string(),
  status: GroupStatus,
  organizerId: z.string(),
});
export type Group = z.infer<typeof Group>;

export const Member = z.object({
  userId: z.string(),
  name: z.string(),
  avatar,
  isOrganizer: z.boolean(),
  gone: z.boolean(),
  /** Бот-участник, которого организатор добавил для показа функций. Не входит в приложение, Telegram не получает. */
  isBot: z.boolean(),
});
export type Member = z.infer<typeof Member>;

// ---------- боты (только организатор, только до жеребьёвки) ----------
/**
 * POST   /api/groups/:id/bots            {name?}  → 201 Member (isBot: true). Без name — имя из встроенного списка. 409 conflict при лимите, 409 already_drawn после жеребьёвки.
 * DELETE /api/groups/:id/bots/:botId              → 204 (только до жеребьёвки).
 * Вишлист бота — те же маршруты вишлиста с параметром ?asBot=<botId>:
 *   GET    /api/groups/:id/wishlist?asBot=…            PUT /api/groups/:id/wishlist/meta?asBot=… («что не дарить» и размеры)
 *   POST   /api/groups/:id/wishlist/items?asBot=…      PATCH|DELETE /api/groups/:id/wishlist/items/:itemId?asBot=…
 * Работает только если вызывает организатор этой группы и бот создан в ЭТОЙ группе, иначе 404 (как у чужой группы).
 * Больше ничего от имени бота организатору недоступно: ни его пара, ни его получатель, ни чаты.
 */
export const BotInput = z.object({ name: name.optional() });
export type BotInput = z.infer<typeof BotInput>;

export const GroupDetail = z.object({
  group: Group,
  members: z.array(Member),
  me: z.object({
    isOrganizer: z.boolean(),
    hasRecipient: z.boolean(),
    bought: z.boolean(),
    received: z.boolean(),
    revealConsent: z.boolean(),
  }),
});
export type GroupDetail = z.infer<typeof GroupDetail>;

export const GroupSummary = z.object({
  id: z.string(),
  name: z.string(),
  status: GroupStatus,
  budget: z.number(),
  currency: z.string(),
  exchangeDate: z.string(),
  memberCount: z.number(),
  isOrganizer: z.boolean(),
});
export type GroupSummary = z.infer<typeof GroupSummary>;

export const InvitePreview = z.object({
  groupId: z.string(),
  name: z.string(),
  budget: z.number(),
  currency: z.string(),
  exchangeDate: z.string(),
  organizerName: z.string(),
  memberCount: z.number(),
  status: GroupStatus,
  isMember: z.boolean(),
  /** открыли персональную ссылку из списка организатора: имя из списка, чтобы человек узнал приглашение */
  personalName: z.string().nullable().optional(),
});
export type InvitePreview = z.infer<typeof InvitePreview>;

// ---------- корпоративный режим: персональные приглашения (ADR-36) ----------
/** Список из таблицы или почты: строка «Имя; контакт» (разделитель ; , или табуляция), контакт необязателен. */
export const InviteImportInput = z.object({ text: z.string().max(100_000) });
export type InviteImportInput = z.infer<typeof InviteImportInput>;
export const PersonalInvite = z.object({
  id: z.string(),
  name: z.string(),
  contact: z.string().nullable(),
  code: z.string(),
  joined: z.boolean(),
  /** имя аккаунта, которым вступили по этой ссылке (может отличаться от имени в списке) */
  joinedName: z.string().nullable(),
});
export type PersonalInvite = z.infer<typeof PersonalInvite>;
export const InviteList = z.object({
  items: z.array(PersonalInvite),
  joined: z.number(),
  /** сколько строк последнего импорта пропущено: пустые, заголовок, повторы */
  skipped: z.number().optional(),
});
export type InviteList = z.infer<typeof InviteList>;

// ---------- складчина (ADR-37) ----------
export const PoolInput = z.object({
  title: z.string().trim().min(1, 'Что дарим?').max(120),
  url: httpUrl.nullable().optional(),
  target: z.number().int().min(1, 'Укажите сумму').max(100_000_000),
});
export type PoolInput = z.infer<typeof PoolInput>;
export const PledgeInput = z.object({ amount: z.number().int().min(0).max(100_000_000) });
export const PoolPaidInput = z.object({ userId: z.string().uuid(), paid: z.boolean() });
export const PoolStatusInput = z.object({ status: z.enum(['collecting', 'bought']) });
export const Pool = z.object({
  id: z.string(),
  /** для кого собираем. Получателю сбор не показываем до раскрытия; ведущему (его Санте) до раскрытия — hidden=true, name='' (ADR-44) */
  receiver: z.object({ name: z.string(), avatar, hidden: z.boolean().optional() }),
  title: z.string(),
  url: z.string().nullable(),
  target: z.number(),
  pledged: z.number(),
  paid: z.number(),
  contributors: z.number(),
  status: z.enum(['collecting', 'bought']),
  /** я Санта этого получателя и веду сбор */
  mine: z.boolean(),
  /** сбор для меня (виден только после раскрытия) */
  forMe: z.boolean(),
  myAmount: z.number(),
  myPaid: z.boolean(),
  /** только ведущему сбор (Санте): кто сколько обещал и отдал. Остальным — null, имена скинувшихся не раскрываем */
  people: z.array(z.object({ userId: z.string(), name: z.string(), amount: z.number(), paid: z.boolean() })).nullable(),
});
export type Pool = z.infer<typeof Pool>;
export const PoolList = z.object({ pools: z.array(Pool) });
export type PoolList = z.infer<typeof PoolList>;

// ---------- анонимная доставка (ADR-38) ----------
export const DeliveryPrefInput = z.object({
  city: z.string().trim().min(1, 'Укажите город').max(60),
  point: z.string().trim().min(3, 'Укажите пункт выдачи или постамат').max(200),
  note: z.string().trim().max(200).nullable().optional(),
});
export type DeliveryPrefInput = z.infer<typeof DeliveryPrefInput>;
export const DeliveryPref = z.object({ city: z.string(), point: z.string(), note: z.string().nullable() });
export type DeliveryPref = z.infer<typeof DeliveryPref>;
export const ParcelInput = z.object({
  place: z.string().trim().min(3, 'Где забрать посылку?').max(200),
  code: z.string().trim().max(64).nullable().optional(),
  note: z.string().trim().max(200).nullable().optional(),
});
export type ParcelInput = z.infer<typeof ParcelInput>;
export const Parcel = z.object({
  place: z.string(),
  code: z.string().nullable(),
  note: z.string().nullable(),
  sentAt: z.string(),
  receivedAt: z.string().nullable(),
});
export type Parcel = z.infer<typeof Parcel>;
/** Всё о доставке, что видно мне: мои пожелания, пункт моего получателя (если я Санта), моя посылка и посылка для меня. */
export const DeliveryState = z.object({
  mine: DeliveryPref.nullable(),
  recipient: DeliveryPref.nullable(),
  sent: Parcel.nullable(),
  incoming: Parcel.nullable(),
});
export type DeliveryState = z.infer<typeof DeliveryState>;

// ---------- исключения и жеребьёвка ----------
export const ExclusionsBody = z.object({
  pairs: z.array(z.tuple([z.string().uuid(), z.string().uuid()])).max(500),
});
export type ExclusionsBody = z.infer<typeof ExclusionsBody>;

export const DrawCheck = z.union([
  z.object({ ok: z.literal(true), warning: z.enum(['small_group', 'organizer_hint']).optional() }),
  z.object({
    ok: z.literal(false),
    reason: z.enum(['too_few', 'impossible', 'too_constrained']),
    blockers: z.array(z.object({ userId: z.string(), name: z.string() })),
  }),
]);
export type DrawCheck = z.infer<typeof DrawCheck>;

// ---------- вишлист ----------
export const WishItemInput = z.object({
  title: z.string().trim().min(1, 'Введите название').max(120),
  comment: z.string().trim().max(500).optional().nullable(),
  url: httpUrl.optional().nullable().or(z.literal('').transform(() => null)),
  imageUrl: httpUrl.optional().nullable().or(z.literal('').transform(() => null)),
  price: z.number().int().min(0).max(100_000_000).optional().nullable(),
  currency: z.string().max(8).optional().nullable(),
});
export type WishItemInput = z.infer<typeof WishItemInput>;

export const WishItem = z.object({
  id: z.string(),
  title: z.string(),
  comment: z.string().nullable(),
  url: z.string().nullable(),
  imageUrl: z.string().nullable(),
  price: z.number().nullable(),
  currency: z.string().nullable(),
});
export type WishItem = z.infer<typeof WishItem>;

/**
 * Ответы умного опросника: { music: { artist: 'Queen', genres: ['rock'], format: ['vinyl'] }, coffee: {} }.
 * Ключ интереса есть — значит интерес выбран (может быть с пустыми ответами). Вопросы и варианты — shared/quiz.ts.
 * Текст ≤ 120 знаков, chips — массив id вариантов, choice — один id. Неизвестные интересы/вопросы/варианты сервер молча отбрасывает.
 */
/** Форма ответа для zod: размеры и числа ключей; смысл (известные вопросы и варианты) проверяет cleanInterestDetails. */
const InterestDetailsSchema = z
  .record(
    z.string().min(1).max(40),
    z.record(z.string().min(1).max(40), z.union([z.string().trim().max(ANSWER_MAX), z.array(z.string().trim().max(ANSWER_MAX)).max(CHIPS_MAX)])),
  )
  .refine((v) => Object.keys(v).length <= INTERESTS_MAX, `Не больше ${INTERESTS_MAX} интересов`);
export const InterestDetails = InterestDetailsSchema;
export type InterestDetails = z.infer<typeof InterestDetails>;

export const WishlistMetaInput = z.object({
  dontGift: z.string().trim().max(1000).default(''),
  sizes: z.string().trim().max(300).default(''),
  /** Не передали — ответы опросника не трогаем. */
  interestDetails: InterestDetails.optional(),
});
/** PUT /groups/:id/wishlist/interests — сохранить только ответы опросника (целиком заменяет прежние). → Wishlist. Те же права и ?asBot=, что у вишлиста. */
export const InterestsInput = z.object({ interestDetails: InterestDetails });

export const Wishlist = z.object({
  items: z.array(WishItem),
  dontGift: z.string(),
  sizes: z.string(),
  /** Ответы опросника; Санта получателя видит их вместе с вишлистом (GET /groups/:id/recipient). */
  interestDetails: InterestDetails,
});
export type Wishlist = z.infer<typeof Wishlist>;

// ---------- пары ----------
/**
 * GET /groups/:id/recipient — кому я дарю (ADR-44). До раскрытия получатель анонимен и для Санты: hidden=true,
 * name='' и avatar='gift' (заглушка), имена участников в тексте вишлиста замаскированы. Вишлист, опросник, размеры и «не дарить» — видны.
 * После раскрытия — настоящие имя и аватар, hidden=false.
 */
export const Recipient = z.object({ name: z.string(), avatar, gone: z.boolean(), hidden: z.boolean(), wishlist: Wishlist });
export type Recipient = z.infer<typeof Recipient>;

export const SantaInfo = z.object({ santaBought: z.boolean(), santaGone: z.boolean() });
export type SantaInfo = z.infer<typeof SantaInfo>;

export const Progress = z.object({ total: z.number(), bought: z.number(), received: z.number() });
export type Progress = z.infer<typeof Progress>;

export const FlagInput = z.object({ value: z.boolean() });

export const ChatSide = z.enum(['recipient', 'santa']);
export type ChatSide = z.infer<typeof ChatSide>;

// Строго 4 поля: ни автора, ни id треда (инвариант анонимности №3). Только если в сообщении что-то скрыто (имя, телефон, @ник…),
// добавляются masked: true и hidden — число скрытых фрагментов; текст уже содержит «▒▒▒» вместо них. Оригинал нигде не хранится.
export const Message = z.object({ seq: z.number(), mine: z.boolean(), text: z.string(), at: z.string(), masked: z.literal(true).optional(), hidden: z.number().optional() });
export type Message = z.infer<typeof Message>;

/** unread — непрочитанные в этом треде, unreadOther — во втором моём треде. Прочитанным тред помечается только при ?read=1. */
export const ChatPage = z.object({ messages: z.array(Message), unread: z.number(), unreadOther: z.number() });
export type ChatPage = z.infer<typeof ChatPage>;

export const SendMessageInput = z.object({ text: z.string().transform((t) => t.replace(/\u0000/g, '')).pipe(z.string().trim().min(1).max(1000)) });
/** POST /groups/:id/chat/preview {text} → ChatPreview: что будет скрыто ДО отправки (ничего не сохраняется). Любой участник группы. */
export const ChatPreview = z.object({ text: z.string(), masked: z.boolean(), hidden: z.number() });
export type ChatPreview = z.infer<typeof ChatPreview>;

export const RevealOpenInput = z.object({ confirmEarly: z.boolean().optional() });

/**
 * ЕДИНОЕ раскрытие: все пары раскрываются в одно время (group.revealAt) или когда организатор жмёт «Раскрыть сейчас». До этого НИКТО
 * (в том числе организатор) не получает ни одной пары, кроме собственной (кому он дарит). Старое согласие по парам (POST /reveal/consent)
 * осталось для совместимости и ни на что не влияет.
 * GET /groups/:id/reveal/status — всегда 200: { revealed, revealAt, secondsLeft, serverNow, revealedAt }; для таймера и анимации.
 *   До раскрытия других данных нет вовсе. На переходе (secondsLeft дошёл до 0) достаточно один раз перезапросить статус — раскрытие ленивое и атомарное.
 * GET /groups/:id/reveal — до раскрытия 409 not_revealed с error.details = { revealAt }, после — RevealResult (вся цепочка «Санта → получатель»).
 * POST /groups/:id/reveal/open — только организатор, статус drawn: «Раскрыть сейчас» для всех сразу; до revealAt без confirmEarly → 409 conflict.
 */
export const RevealStatus = z.object({
  revealed: z.boolean(),
  revealAt: z.string(),
  /** Секунд до раскрытия (0, если пора или уже раскрыто). Считает сервер — часы устройства не нужны. */
  secondsLeft: z.number(),
  serverNow: z.string(),
  revealedAt: z.string().nullable(),
  /** Группа ещё не прошла жеребьёвку: раскрывать нечего. */
  drawn: z.boolean(),
});
export type RevealStatus = z.infer<typeof RevealStatus>;

export const RevealPair = z.object({
  giver: z.object({ name: z.string(), avatar }),
  receiver: z.object({ name: z.string(), avatar }),
  thanks: z.string().nullable(),
  /** Адрес фото подарка к благодарности (GET, только участникам после раскрытия) или null. Само фото в JSON не входит. */
  thanksPhotoUrl: z.string().nullable(),
  /** true — в этой паре получатель я (кому можно написать благодарность). */
  toMe: z.boolean(),
  /** «Угадай Санту»: кого получатель называл своим Сантой (null — не гадал) и угадал ли. */
  guess: z.object({ name: z.string(), avatar, right: z.boolean() }).nullable().optional(),
});
/** После раскрытия — вся цепочка группы одним списком (отсортирована по имени Санты). someHidden всегда false (поле оставлено для совместимости). */
export const RevealResult = z.object({
  pairs: z.array(RevealPair),
  someHidden: z.boolean(),
  revealedAt: z.string().nullable(),
  /** «Угадай Санту»: сколько человек гадали и сколько угадали. */
  guesses: z.object({ guessed: z.number(), right: z.number() }).optional(),
});
export type RevealResult = z.infer<typeof RevealResult>;

/**
 * «Угадай Санту» (ADR-43). GET/PUT /groups/:id/guess — только участникам.
 * До раскрытия: моя догадка (userId или null), варианты — все живые люди группы, кроме меня (не зависят от пар),
 * и агрегат «гадают N из M». Правильность — только в GET /reveal после раскрытия.
 */
export const GuessInput = z.object({ userId: z.string().uuid().nullable() });
export const GuessState = z.object({
  open: z.boolean(),
  mine: z.string().nullable(),
  options: z.array(z.object({ userId: z.string(), name: z.string(), avatar })),
  guessed: z.number(),
  total: z.number(),
});
export type GuessState = z.infer<typeof GuessState>;
/** Серверный итог игры (не уходит наружу целиком). */
export type GuessBoard = { byReceiver: Map<string, { guessId: string; right: boolean }>; guessed: number; right: number };

/**
 * photo — JPEG в base64 (без префикса data:), уже перекодированный клиентом (≤ 1024 px, без EXIF); сервер проверяет сигнатуру и размер ≤ 300 КБ.
 * Не передано — фото остаётся как было; null — убрать фото.
 */
export const ThanksInput = z.object({
  text: z.string().trim().min(1).max(500),
  photo: z.string().max(600_000).nullable().optional(),
});
export type ThanksInput = z.infer<typeof ThanksInput>;

// ---------- ИИ и ссылки ----------
export const GiftIdea = z.object({
  title: z.string(),
  why: z.string(),
  priceMin: z.number(),
  priceMax: z.number(),
  searchQuery: z.string(),
});
export type GiftIdea = z.infer<typeof GiftIdea>;
export const IdeasResult = z.object({
  ideas: z.array(GiftIdea),
  source: z.enum(['ai', 'cache', 'fallback']),
  /** идеи пока по-русски: клиент запрашивает перевод на язык Санты (POST …/recipient/ideas/translate) */
  translate: z.boolean().optional(),
});
export type IdeasResult = z.infer<typeof IdeasResult>;

/**
 * Идеи по интересам и ответам опросника (без ИИ: шаблоны с подстановкой + база gift_ideas, пока она пуста — встроенный список).
 * POST /api/ideas (вошедший пользователь) → SuggestResult. Идеи «по ответам» идут первыми (specific: true): «Виниловая пластинка Queen».
 * GET  /api/groups/:id/recipient/suggestions (даритель) → SuggestResult по вишлисту получателя и бюджету группы.
 * У каждой идеи свой emoji (id → иконка), готовые ссылки поиска в Kaspi и Wildberries; цены в тенге.
 */
export const SuggestInput = z.object({
  interests: z.array(z.string().max(40)).max(20).default([]),
  interestDetails: InterestDetails.default({}),
  /** Бюджет в тенге; 0 — без ограничения. */
  budget: z.number().int().min(0).max(100_000_000).default(0),
  dontGift: z.string().max(1000).default(''),
  kind: z.enum(['thing', 'experience', 'any']).default('any'),
  limit: z.number().int().min(1).max(40).default(12),
});
export type SuggestInput = z.infer<typeof SuggestInput>;
export const SuggestedIdeaSchema = z.object({
  id: z.string(),
  interest: z.string(),
  emoji: z.string(),
  title: z.string(),
  why: z.string(),
  priceMin: z.number(),
  priceMax: z.number(),
  searchQuery: z.string(),
  kind: z.enum(['thing', 'experience']),
  specific: z.boolean(),
  links: z.object({ kaspi: z.string(), wildberries: z.string() }),
});
/** source: db — идеи из таблицы gift_ideas; builtin — встроенный список. */
export const SuggestResult = z.object({ ideas: z.array(SuggestedIdeaSchema), source: z.enum(['db', 'builtin']) });
export type SuggestResult = z.infer<typeof SuggestResult>;

/** POST /api/catalog/sync-ideas (куратор): забрать идеи из внешней базы в gift_ideas. Идемпотентно по id; идеи, исчезнувшие из источника, удаляются. */
export const IdeasSyncResult = z.object({
  /** Ревизия источника (rev), если есть. */
  rev: z.number().nullable(),
  fetched: z.number(),
  imported: z.number(),
  updated: z.number(),
  removed: z.number(),
  /** Пропущено: по статусу (remove/fix…), как неуместные для Санты, без названия. */
  skipped: z.object({ status: z.number(), inappropriate: z.number(), invalid: z.number() }),
  /** Строк в gift_ideas после синхронизации. */
  total: z.number(),
  /** Категории источника, которых нет среди интересов приложения (хранятся как есть). */
  unknownCategories: z.array(z.string()),
});
export type IdeasSyncResult = z.infer<typeof IdeasSyncResult>;

export const UnfurlInput = z.object({ url: httpUrl });
export const UnfurlResult = z.object({
  title: z.string().nullable(),
  imageUrl: z.string().nullable(),
  price: z.number().nullable(),
  currency: z.string().nullable(),
  /** true — магазин не отдал страницу, название угадано по адресу ссылки. */
  partial: z.boolean(),
  /** id магазина из shared/stores (kaspi, wildberries…), если ссылка с известного маркетплейса */
  store: z.string().nullable().optional(),
  /** откуда данные: page — карточка товара со страницы, api — открытый каталог магазина, url — только адрес ссылки */
  source: z.enum(['page', 'api', 'url', 'relay']).optional(),
  /** для цены из истории цен (Wildberries): цена на последнее изменение, а не обязательно сегодняшняя */
  priceNote: z.string().nullable().optional(),
});
export type UnfurlResult = z.infer<typeof UnfurlResult>;

// ---------- уведомления ----------
export const NotificationDTO = z.object({
  id: z.string(),
  kind: z.string(),
  title: z.string(),
  body: z.string(),
  link: z.string().nullable(),
  at: z.string(),
  read: z.boolean(),
});
export type NotificationDTO = z.infer<typeof NotificationDTO>;
export const NotificationsPage = z.object({ items: z.array(NotificationDTO), unread: z.number() });
export type NotificationsPage = z.infer<typeof NotificationsPage>;

export const TelegramLink = z.object({ url: z.string().nullable(), configured: z.boolean(), code: z.string().optional(), bot: z.string().optional() });
export type TelegramLink = z.infer<typeof TelegramLink>;

/** Вход из Telegram Mini App: сырая строка `Telegram.WebApp.initData`. */
export const TelegramAuthInput = z.object({ initData: z.string().min(10).max(4096) });
export type TelegramAuthInput = z.infer<typeof TelegramAuthInput>;

// ---------- каталог подарков ----------
export const CatalogStatus = z.enum(['pending', 'approved', 'rejected']);
export type CatalogStatus = z.infer<typeof CatalogStatus>;

/** Карточка в публичной выдаче (только approved). */
export const CatalogItem = z.object({
  id: z.string(),
  url: z.string(),
  title: z.string(),
  imageUrl: z.string().nullable(),
  price: z.number().nullable(),
  currency: z.string().nullable(),
  /** корзина по цене в тенге: under5k | 5to15k | 15to30k | over30k; null — цены нет */
  budgetBand: z.string().nullable(),
  /** цена в тенге (для карточек в другой валюте — по ориентировочному курсу); null — цены нет */
  priceKzt: z.number().nullable().optional(),
  store: z.string().nullable(),
  tags: z.array(z.string()),
  /** сколько запрошенных тегов совпало (0 без фильтра по тегам) */
  matched: z.number(),
  checkedAt: z.string().nullable(),
});
export type CatalogItem = z.infer<typeof CatalogItem>;

export const CatalogPage = z.object({ items: z.array(CatalogItem), nextCursor: z.string().nullable() });
export type CatalogPage = z.infer<typeof CatalogPage>;

/** Карточка для куратора: всё то же плюс статус, жалобы и пометка «разобрать позже». */
export const CuratorItem = CatalogItem.omit({ matched: true }).extend({
  status: CatalogStatus,
  source: z.enum(['parse', 'manual']),
  needsRecheck: z.boolean(),
  reports: z.number(),
  addedBy: z.string().nullable(),
  reviewedBy: z.string().nullable(),
  createdAt: z.string(),
});
export type CuratorItem = z.infer<typeof CuratorItem>;

export const CatalogQueuePage = z.object({
  items: z.array(CuratorItem),
  nextCursor: z.string().nullable(),
  counts: z.object({ pending: z.number(), approved: z.number(), rejected: z.number() }),
});
export type CatalogQueuePage = z.infer<typeof CatalogQueuePage>;

export const CatalogImportInput = z.object({
  urls: z.array(z.string().max(2000)).min(1, 'Вставьте хотя бы одну ссылку').max(CATALOG_MAX_IMPORT, `Не больше ${CATALOG_MAX_IMPORT} ссылок за раз`),
});
export type CatalogImportInput = z.infer<typeof CatalogImportInput>;

export const CatalogImportRow = z.object({
  /** ссылка как её прислали */
  url: z.string(),
  /** created — карточка создана (pending); duplicate — такая уже есть (item — существующая); invalid — не ссылка/не https/внутренний адрес/не удалось разобрать; later — создана без данных, разобрать позже */
  result: z.enum(['created', 'duplicate', 'invalid', 'later']),
  reason: z.string().optional(),
  item: CuratorItem.optional(),
  /** откуда теги: ai — ИИ, keywords — словарь, cache — ИИ-ответ из кеша */
  tagSource: z.enum(['ai', 'cache', 'keywords']).optional(),
});
export type CatalogImportRow = z.infer<typeof CatalogImportRow>;

export const CatalogImportResult = z.object({
  rows: z.array(CatalogImportRow),
  counts: z.object({ created: z.number(), duplicate: z.number(), invalid: z.number(), later: z.number() }),
});
export type CatalogImportResult = z.infer<typeof CatalogImportResult>;

export const CatalogPatchInput = z.object({
  title: z.string().trim().min(1, 'Введите название').max(120).optional(),
  price: z.number().int().min(0).max(100_000_000).nullable().optional(),
  currency: z.enum(['KZT', 'RUB', 'USD', 'EUR']).nullable().optional(),
  imageUrl: z.string().trim().max(2000).nullable().optional(),
  tags: z.array(z.string().max(40)).max(20).optional(),
  status: CatalogStatus.optional(),
});
export type CatalogPatchInput = z.infer<typeof CatalogPatchInput>;

export const CatalogRecheckResult = z.object({ item: CuratorItem, refreshed: z.boolean() });
export type CatalogRecheckResult = z.infer<typeof CatalogRecheckResult>;

export const CatalogBatchRecheckInput = z.object({ ids: z.array(z.string().uuid()).min(1).max(CATALOG_MAX_IMPORT) });
export const CatalogBatchRecheckResult = z.object({ items: z.array(CuratorItem), refreshed: z.number(), left: z.number() });
export type CatalogBatchRecheckResult = z.infer<typeof CatalogBatchRecheckResult>;

export const CatalogReportResult = z.object({ ok: z.literal(true), already: z.boolean(), hidden: z.boolean() });
export type CatalogReportResult = z.infer<typeof CatalogReportResult>;

// ---------- Эльф-разведчик (ADR-41) ----------
// Санта называет, что хочет узнать; ИИ прячет это в анкету из 3 вопросов среди отвлекающих.
// Получатель видит только вопросы (ElfInbox), тема и номер «настоящего» вопроса — только у Санты и модели.
export const ElfAskInput = z.object({ topic: z.string().trim().min(3).max(140) });
export const ElfAnswerInput = z.object({
  answers: z
    .array(z.object({ choice: z.string().max(80).nullable(), note: z.string().trim().max(120).default('') }))
    .min(1)
    .max(4),
});
export type ElfQuestion = { q: string; options: string[] };
export type ElfMission = {
  id: string;
  topic: string;
  status: 'asked' | 'answered' | 'skipped';
  report: string | null;
  createdAt: string;
  answeredAt: string | null;
};
/** GET /groups/:id/elf — для Санты: его миссии, сколько осталось, можно ли отправить ещё (нет открытой). */
export type ElfPage = { missions: ElfMission[]; left: number; canAsk: boolean; /** только в ответе POST: ИИ недоступен, эльф задал общий вопрос вместо темы */ generic?: boolean };
/** GET /groups/:id/elf/inbox — для получателя: открытая анкета без темы и без указания, какой вопрос «настоящий». */
export type ElfInbox = { mission: { id: string; questions: ElfQuestion[] } | null };
