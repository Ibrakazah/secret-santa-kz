import { sql } from 'drizzle-orm';
import type { InterestDetails } from '../../shared/quiz.js';
import {
  pgTable, uuid, text, integer, boolean, timestamp, date, bigint, jsonb,
  primaryKey, uniqueIndex, index, check, pgEnum, customType,
} from 'drizzle-orm/pg-core';

/** bytea: node-postgres отдаёт Buffer, PGlite — Uint8Array; наружу всегда Uint8Array. */
const bytea = customType<{ data: Uint8Array; driverData: Uint8Array }>({
  dataType: () => 'bytea',
  fromDriver: (v) => (v instanceof Uint8Array ? v : new Uint8Array(v as ArrayLike<number>)),
});

export const groupStatus = pgEnum('group_status', ['open', 'drawn', 'revealed']);

export const users = pgTable(
  'users',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    email: text('email'),
    passwordHash: text('password_hash'),
    name: text('name').notNull(),
    avatar: text('avatar').notNull(),
    isDemo: boolean('is_demo').notNull().default(false),
    /** Бот-участник (добавляет организатор для показа функций): без пароля и сессий, без Telegram. */
    isBot: boolean('is_bot').notNull().default(false),
    /** Группа, в которой создан бот; управлять им может только организатор этой группы. Без FK: строки ботов чистим явно. */
    botGroupId: uuid('bot_group_id'),
    tgChatId: bigint('tg_chat_id', { mode: 'number' }),
    /** Язык интерфейса (ru/kk/en): на нём приходят уведомления и сообщения бота. */
    lang: text('lang').notNull().default('ru'),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('users_email_uq').on(sql`lower(${t.email})`).where(sql`${t.deletedAt} is null`),
    uniqueIndex('users_tg_uq').on(t.tgChatId),
  ],
);

export const sessions = pgTable('sessions', {
  idHash: text('id_hash').primaryKey(),
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
});

// Сброс пароля кодом через Telegram-бота (ADR-39): одна активная заявка на пользователя, хранится хеш кода.
export const passwordResets = pgTable('password_resets', {
  userId: uuid('user_id').primaryKey().references(() => users.id, { onDelete: 'cascade' }),
  codeHash: text('code_hash').notNull(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  attempts: integer('attempts').notNull().default(0),
});

export const groups = pgTable('groups', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: text('name').notNull(),
  budget: integer('budget').notNull(),
  currency: text('currency').notNull().default('KZT'),
  drawAt: timestamp('draw_at', { withTimezone: true }).notNull(),
  exchangeDate: date('exchange_date').notNull(),
  tz: text('tz').notNull().default('Asia/Almaty'),
  autoDraw: boolean('auto_draw').notNull().default(false),
  inviteCode: text('invite_code').notNull().unique(),
  organizerId: uuid('organizer_id').notNull().references(() => users.id),
  status: groupStatus('status').notNull().default('open'),
  drawnAt: timestamp('drawn_at', { withTimezone: true }),
  revealedAt: timestamp('revealed_at', { withTimezone: true }),
  /** Когда раскрыть ВСЕ пары сразу. null — по умолчанию: 12:00 в день вручения по поясу группы (shared/time.ts effectiveRevealAt). */
  revealAt: timestamp('reveal_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

/**
 * Персональные приглашения (корпоративный режим, ADR-36): организатор импортирует список «имя; контакт»,
 * каждому — свой код (8 символов, у группы — 6). Код ведёт в ту же группу и отмечает, кто из списка вступил.
 * Имена и контакты из списка видит только организатор.
 */
export const groupInvites = pgTable(
  'group_invites',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    groupId: uuid('group_id').notNull().references(() => groups.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    contact: text('contact'),
    code: text('code').notNull().unique(),
    joinedUserId: uuid('joined_user_id').references(() => users.id, { onDelete: 'set null' }),
    joinedAt: timestamp('joined_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('group_invites_group_idx').on(t.groupId)],
);

export const memberships = pgTable(
  'memberships',
  {
    groupId: uuid('group_id').notNull().references(() => groups.id, { onDelete: 'cascade' }),
    userId: uuid('user_id').notNull().references(() => users.id),
    joinedAt: timestamp('joined_at', { withTimezone: true }).notNull().defaultNow(),
    sizes: text('sizes').notNull().default(''),
    dontGift: text('dont_gift').notNull().default(''),
    bought: boolean('bought').notNull().default(false),
    received: boolean('received').notNull().default(false),
    revealConsent: boolean('reveal_consent').notNull().default(false),
    ghost: boolean('ghost').notNull().default(false),
    /** Ответы умного опросника: интерес → вопрос → ответ (shared/quiz.ts). Видны дарителю вместе с вишлистом. */
    interestDetails: jsonb('interest_details').$type<InterestDetails>().notNull().default(sql`'{}'::jsonb`),
  },
  (t) => [primaryKey({ columns: [t.groupId, t.userId] }), index('memberships_user_idx').on(t.userId)],
);

export const exclusions = pgTable(
  'exclusions',
  {
    groupId: uuid('group_id').notNull().references(() => groups.id, { onDelete: 'cascade' }),
    userA: uuid('user_a').notNull(),
    userB: uuid('user_b').notNull(),
  },
  (t) => [primaryKey({ columns: [t.groupId, t.userA, t.userB] }), check('excl_order', sql`${t.userA} < ${t.userB}`)],
);

export const wishlistItems = pgTable(
  'wishlist_items',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    groupId: uuid('group_id').notNull().references(() => groups.id, { onDelete: 'cascade' }),
    userId: uuid('user_id').notNull().references(() => users.id),
    title: text('title').notNull(),
    comment: text('comment'),
    url: text('url'),
    imageUrl: text('image_url'),
    price: integer('price'),
    currency: text('currency'),
    position: integer('position').notNull().default(0),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('wishlist_owner_idx').on(t.groupId, t.userId)],
);

// Пары. Читают ТОЛЬКО модули draw/, pairs/, account/, notify/events.ts (проверка в tests/features.test.ts («инварианты кода»)).
export const assignments = pgTable(
  'assignments',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    groupId: uuid('group_id').notNull().references(() => groups.id, { onDelete: 'cascade' }),
    giverId: uuid('giver_id').notNull().references(() => users.id),
    receiverId: uuid('receiver_id').notNull().references(() => users.id),
    giverLastReadSeq: integer('giver_last_read_seq').notNull().default(0),
    receiverLastReadSeq: integer('receiver_last_read_seq').notNull().default(0),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('assign_giver_uq').on(t.groupId, t.giverId),
    uniqueIndex('assign_receiver_uq').on(t.groupId, t.receiverId),
  ],
);

export const messages = pgTable(
  'messages',
  {
    assignmentId: uuid('assignment_id').notNull().references(() => assignments.id, { onDelete: 'cascade' }),
    seq: integer('seq').notNull(),
    fromGiver: boolean('from_giver').notNull(),
    /** Уже очищенный текст (shared/redact.ts): оригинал с именами не хранится. */
    body: text('body').notNull(),
    /** Сколько фрагментов скрыто при отправке (0 — ничего). */
    masked: integer('masked').notNull().default(0),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.assignmentId, t.seq] })],
);

/** Верхняя граница фото благодарности в байтах; та же цифра — в CHECK таблицы и в проверке маршрута. */
export const THANKS_PHOTO_MAX = 300 * 1024;

/**
 * Складчина (бонус ТЗ, ADR-37): Санта получателя открывает сбор на крупный подарок, остальные (кроме получателя) скидываются.
 * Привязана к паре: Санту отдельно не храним и наружу не отдаём; отмена жеребьёвки удаляет сбор каскадом.
 * Денег приложение не принимает — только учёт обещанных сумм и отметки «деньги получены», «подарок куплен».
 */
export const pools = pgTable(
  'pools',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    groupId: uuid('group_id').notNull().references(() => groups.id, { onDelete: 'cascade' }),
    assignmentId: uuid('assignment_id').notNull().unique().references(() => assignments.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    url: text('url'),
    target: integer('target').notNull(),
    status: text('status').notNull().default('collecting'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('pools_group_idx').on(t.groupId), check('pools_status_ck', sql`${t.status} in ('collecting', 'bought')`)],
);

export const poolContributions = pgTable(
  'pool_contributions',
  {
    poolId: uuid('pool_id').notNull().references(() => pools.id, { onDelete: 'cascade' }),
    userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    amount: integer('amount').notNull(),
    paid: boolean('paid').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.poolId, t.userId] }), check('pool_amount_ck', sql`${t.amount} > 0`)],
);

// Анонимная доставка (ADR-38): куда получателю удобно забрать посылку — пункт выдачи или постамат, НЕ домашний адрес.
// Видит только его Санта. Удаляется при раскрытии пар и вместе с участием в группе.
export const deliveryPrefs = pgTable(
  'delivery_prefs',
  {
    groupId: uuid('group_id').notNull().references(() => groups.id, { onDelete: 'cascade' }),
    userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    city: text('city').notNull(),
    point: text('point').notNull(),
    note: text('note'),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.groupId, t.userId] })],
);

// Посылка Санты: где лежит и код получения. Получатель видит её без имени отправителя; после «забрал(а)» код стирается.
export const parcels = pgTable('parcels', {
  assignmentId: uuid('assignment_id').primaryKey().references(() => assignments.id, { onDelete: 'cascade' }),
  groupId: uuid('group_id').notNull().references(() => groups.id, { onDelete: 'cascade' }),
  place: text('place').notNull(),
  code: text('code'),
  note: text('note'),
  sentAt: timestamp('sent_at', { withTimezone: true }).notNull().defaultNow(),
  receivedAt: timestamp('received_at', { withTimezone: true }),
});

export const thanks = pgTable(
  'thanks',
  {
  assignmentId: uuid('assignment_id').primaryKey().references(() => assignments.id, { onDelete: 'cascade' }),
  text: text('text').notNull(),
  /** Фото подарка (ADR-35): JPEG, перекодированный на клиенте (≤ 1024 px, без EXIF), ≤ 300 КБ. Отдаётся отдельным маршрутом, не в JSON. */
  photo: bytea('photo'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [check('thanks_photo_size_ck', sql`${t.photo} is null or octet_length(${t.photo}) <= 307200`)],
);

/**
 * Эльф-разведчик (ADR-41): Санта задаёт тему, ИИ прячет её в анкету из 3 вопросов среди отвлекающих.
 * АНОНИМНОСТЬ: получатель видит только questions; topic и target — только Санте и модели. Удаляется каскадом с парой.
 */
export const elfMissions = pgTable(
  'elf_missions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    assignmentId: uuid('assignment_id').notNull().references(() => assignments.id, { onDelete: 'cascade' }),
    topic: text('topic').notNull(),
    questions: jsonb('questions').$type<{ q: string; options: string[] }[]>().notNull(),
    /** Номер вопроса, который отвечает на тему Санты; получателю не отдаётся. */
    target: integer('target').notNull(),
    answers: jsonb('answers').$type<{ choice: string | null; note: string }[]>(),
    report: text('report'),
    /** asked — ждёт ответа, answered — вывод готов, skipped — получатель пропустил. */
    status: text('status').notNull().default('asked'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    answeredAt: timestamp('answered_at', { withTimezone: true }),
  },
  (t) => [index('elf_assign_idx').on(t.assignmentId, t.createdAt)],
);

// Outbox: пишется в той же транзакции, что и событие.
export const notifications = pgTable(
  'notifications',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    groupId: uuid('group_id'),
    kind: text('kind').notNull(),
    title: text('title').notNull(),
    body: text('body').notNull(),
    // тот же текст на всех языках интерфейса: колокольчик показывает уведомление на текущем языке, даже если его сменили после (ADR-40)
    i18n: jsonb('i18n').$type<Partial<Record<'ru' | 'kk' | 'en', { title: string; body: string }>>>(),
    link: text('link'),
    dedupeKey: text('dedupe_key').unique(),
    tgSentAt: timestamp('tg_sent_at', { withTimezone: true }),
    tgAttempts: integer('tg_attempts').notNull().default(0),
    readAt: timestamp('read_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('notif_user_idx').on(t.userId, t.createdAt)],
);

export const tgLinkTokens = pgTable('tg_link_tokens', {
  token: text('token').primaryKey(),
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  consumedAt: timestamp('consumed_at', { withTimezone: true }),
});

export const rateLimits = pgTable('rate_limits', {
  key: text('key').primaryKey(),
  windowStart: timestamp('window_start', { withTimezone: true }).notNull(),
  count: integer('count').notNull(),
});

export const aiCache = pgTable('ai_cache', {
  hash: text('hash').primaryKey(),
  ideas: jsonb('ideas').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

// Служебное: время последнего запуска задач (ленивый cron)
export const jobState = pgTable('job_state', {
  name: text('name').primaryKey(),
  lastRunAt: timestamp('last_run_at', { withTimezone: true }).notNull(),
});


// Казахстанский ретранслятор парсера: задания для агента на ноутбуке (пулл-схема, без входящих туннелей).
export const relayJobs = pgTable(
  'relay_jobs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    url: text('url').notNull(),
    /** Кто попросил (для лимита заданий на пользователя); без внешнего ключа: задание живёт минуты. */
    userId: uuid('user_id'),
    /** pending → claimed → done | failed */
    status: text('status').notNull().default('pending'),
    result: jsonb('result'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    claimedAt: timestamp('claimed_at', { withTimezone: true }),
  },
  (t) => [index('relay_jobs_status_idx').on(t.status, t.createdAt)],
);

// Готовые карточки от ретранслятора (и «прогрев» демо): ключ — sha256 нормализованной ссылки.
export const productCache = pgTable('product_cache', {
  urlHash: text('url_hash').primaryKey(),
  url: text('url').notNull(),
  result: jsonb('result').notNull(),
  fetchedAt: timestamp('fetched_at', { withTimezone: true }).notNull().defaultNow(),
});

// Краудсорсный каталог подарков: карточки наполняют кураторы (пакетная загрузка ссылок), наружу отдаётся только approved.
export const catalogItems = pgTable(
  'catalog_items',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    url: text('url').notNull(),
    /** sha256 нормализованной ссылки (market/relay.ts normalizeUrl): одна карточка на товар, как бы ни выглядела ссылка. */
    urlHash: text('url_hash').notNull(),
    /** Пустое название — ссылка ещё не разобрана (needsRecheck); публиковать такую карточку нельзя. */
    title: text('title').notNull().default(''),
    imageUrl: text('image_url'),
    price: integer('price'),
    currency: text('currency'),
    /** Корзина по цене в тенге (shared/catalog.ts budgetBand), пересчитывается при каждом изменении цены. */
    budgetBand: text('budget_band'),
    store: text('store'),
    /** Теги из закрытой таксономии shared/catalog.ts: интересы, кому, повод. */
    tags: text('tags').array().notNull().default(sql`'{}'::text[]`),
    /** pending → approved | rejected; approved с ≥3 жалобами возвращается в pending. */
    status: text('status').notNull().default('pending'),
    /** parse — ссылка из пакетной загрузки или сида, manual — карточка поправлена куратором. */
    source: text('source').notNull().default('parse'),
    /** «Разобрать позже»: не успели за бюджет времени или магазин отдал только название из адреса. */
    needsRecheck: boolean('needs_recheck').notNull().default(false),
    /** Кто добавил / кто проверил; null — сид-скрипт. Без внешнего ключа: аккаунт могут удалить, карточка остаётся. */
    addedBy: uuid('added_by'),
    reviewedBy: uuid('reviewed_by'),
    reports: integer('reports').notNull().default(0),
    checkedAt: timestamp('checked_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('catalog_url_hash_uq').on(t.urlHash),
    index('catalog_status_created_idx').on(t.status, t.createdAt, t.id),
    index('catalog_tags_gin').using('gin', t.tags),
    check('catalog_status_ck', sql`${t.status} in ('pending','approved','rejected')`),
  ],
);

// Жалобы на карточки: одна на пользователя (первичный ключ), поэтому счётчик нельзя накрутить повторами.
export const catalogReports = pgTable(
  'catalog_reports',
  {
    itemId: uuid('item_id').notNull().references(() => catalogItems.id, { onDelete: 'cascade' }),
    userId: uuid('user_id').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.itemId, t.userId] })],
);

// База идей подарков: зеркало внешней базы (IDEAS_SOURCE_URL, по умолчанию santa-ideas.vercel.app), обновляется куратором (POST /api/catalog/sync-ideas).
// Публичные подсказки берут идеи отсюда; пока таблица пуста — из встроенного списка shared/gifts.ts.
export const giftIdeas = pgTable(
  'gift_ideas',
  {
    /** id идеи во внешней базе. */
    id: text('id').primaryKey(),
    /** Категория как есть во внешней базе (интерес приложения или своя: handmade, kz, office…). */
    cat: text('cat').notNull(),
    title: text('title').notNull(),
    why: text('why').notNull().default(''),
    /** Ориентир цены в тенге; null — цена не указана (в подсказки не попадает). */
    min: integer('min'),
    max: integer('max'),
    q: text('q').notNull().default(''),
    kind: text('kind').notNull().default('thing'),
    /** new | keep (остальные статусы при импорте пропускаются). */
    status: text('status').notNull().default('new'),
    source: text('source').notNull().default('santa-ideas'),
    ord: integer('ord').notNull().default(0),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('gift_ideas_cat_idx').on(t.cat), check('gift_ideas_kind_ck', sql`${t.kind} in ('thing','experience')`)],
);

/**
 * «Угадай Санту» (ADR-43): до раскрытия каждый тайно выбирает, кто, по его мнению, его Санта.
 * Догадку видит только её автор; правильность становится известна всем только после раскрытия.
 */
export const santaGuesses = pgTable(
  'santa_guesses',
  {
    groupId: uuid('group_id').notNull().references(() => groups.id, { onDelete: 'cascade' }),
    userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    guessId: uuid('guess_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.groupId, t.userId] })],
);
