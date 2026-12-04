import { sql } from 'drizzle-orm';
import {
  pgTable, uuid, text, integer, boolean, timestamp, date, bigint, jsonb,
  primaryKey, uniqueIndex, index, check, pgEnum,
} from 'drizzle-orm/pg-core';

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
    tgChatId: bigint('tg_chat_id', { mode: 'number' }),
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
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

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
    body: text('body').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.assignmentId, t.seq] })],
);

export const thanks = pgTable('thanks', {
  assignmentId: uuid('assignment_id').primaryKey().references(() => assignments.id, { onDelete: 'cascade' }),
  text: text('text').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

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
