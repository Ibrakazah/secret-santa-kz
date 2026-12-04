// Единый контракт между фронтом и бэком. Меняется только вместе на обеих сторонах.
import { z } from 'zod';

// ---------- примитивы ----------
export const httpUrl = z
  .string()
  .trim()
  .max(2000)
  .refine((v) => {
    try {
      const u = new URL(v);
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
export const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Дата в формате ГГГГ-ММ-ДД');

export const ErrorCode = z.enum([
  'unauthorized', 'not_found', 'forbidden', 'validation', 'draw_impossible',
  'already_drawn', 'too_few_members', 'rate_limited', 'conflict', 'not_revealed', 'internal',
]);
export type ErrorCode = z.infer<typeof ErrorCode>;
export type ApiError = { error: { code: ErrorCode; message: string; details?: unknown } };

// ---------- пользователь ----------
export const Me = z.object({
  id: z.string(),
  name: z.string(),
  avatar,
  telegramLinked: z.boolean(),
  isDemo: z.boolean(),
  /** Куратор каталога подарков (id в env CURATOR_USER_IDS): видит очередь модерации и пакетную загрузку. */
  isCurator: z.boolean(),
});
export type Me = z.infer<typeof Me>;

export const MockUser = z.object({ id: z.string(), name: z.string(), avatar });
export type MockUser = z.infer<typeof MockUser>;

export const MockLoginInput = z.object({ userId: z.string().uuid() });
export const MockRegisterInput = z.object({ name, avatar });
export const email = z.string().trim().toLowerCase().max(200).regex(/^[^\s@]+@[^\s@]+$/, 'Введите почту');
export const password = z.string().min(8, 'Пароль — минимум 8 символов').max(200);
export const RegisterInput = z.object({ email, password, name, avatar });
export const LoginInput = z.object({ email, password: z.string().min(1).max(200) });
export type RegisterInput = z.infer<typeof RegisterInput>;
export type LoginInput = z.infer<typeof LoginInput>;

export const AuthConfig = z.object({ mock: z.boolean(), password: z.boolean() });
export type AuthConfig = z.infer<typeof AuthConfig>;

export const PatchMeInput =z.object({ name: name.optional(), avatar: avatar.optional() });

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
  });
export type GroupInput = z.infer<typeof GroupInput>;

export const PatchGroupInput = z.object({
  name: z.string().trim().min(1).max(60).optional(),
  budget: z.number().int().min(0).max(100_000_000).optional(),
  drawAt: z.string().datetime({ offset: true }).optional(),
  exchangeDate: isoDate.optional(),
  autoDraw: z.boolean().optional(),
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
/** Не больше стольких ботов на группу. */
export const BOTS_MAX = 6;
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
export const ASBOT_PARAM = 'asBot';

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
});
export type InvitePreview = z.infer<typeof InvitePreview>;

// ---------- исключения и жеребьёвка ----------
export const ExclusionsBody = z.object({
  pairs: z.array(z.tuple([z.string().uuid(), z.string().uuid()])).max(500),
});
export type ExclusionsBody = z.infer<typeof ExclusionsBody>;

export const DrawCheck = z.union([
  z.object({ ok: z.literal(true), warning: z.literal('small_group').optional() }),
  z.object({
    ok: z.literal(false),
    reason: z.enum(['too_few', 'impossible']),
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

export const WishlistMetaInput = z.object({
  dontGift: z.string().trim().max(1000).default(''),
  sizes: z.string().trim().max(300).default(''),
});

export const Wishlist = z.object({
  items: z.array(WishItem),
  dontGift: z.string(),
  sizes: z.string(),
});
export type Wishlist = z.infer<typeof Wishlist>;

// ---------- пары ----------
export const Recipient = z.object({ name: z.string(), avatar, gone: z.boolean(), wishlist: Wishlist });
export type Recipient = z.infer<typeof Recipient>;

export const SantaInfo = z.object({ santaBought: z.boolean(), santaGone: z.boolean() });
export type SantaInfo = z.infer<typeof SantaInfo>;

export const Progress = z.object({ total: z.number(), bought: z.number(), received: z.number() });
export type Progress = z.infer<typeof Progress>;

export const FlagInput = z.object({ value: z.boolean() });

export const ChatSide = z.enum(['recipient', 'santa']);
export type ChatSide = z.infer<typeof ChatSide>;

// Строго 4 поля: ни автора, ни id треда (инвариант анонимности №3).
export const Message = z.object({ seq: z.number(), mine: z.boolean(), text: z.string(), at: z.string() });
export type Message = z.infer<typeof Message>;

/** unread — непрочитанные в этом треде, unreadOther — во втором моём треде. Прочитанным тред помечается только при ?read=1. */
export const ChatPage = z.object({ messages: z.array(Message), unread: z.number(), unreadOther: z.number() });
export type ChatPage = z.infer<typeof ChatPage>;

export const SendMessageInput = z.object({ text: z.string().trim().min(1).max(1000) });

export const RevealOpenInput = z.object({ confirmEarly: z.boolean().optional() });

export const RevealPair = z.object({
  giver: z.object({ name: z.string(), avatar }),
  receiver: z.object({ name: z.string(), avatar }),
  thanks: z.string().nullable(),
  /** true — в этой паре получатель я (кому можно написать благодарность). */
  toMe: z.boolean(),
});
export const RevealResult = z.object({ pairs: z.array(RevealPair), someHidden: z.boolean() });
export type RevealResult = z.infer<typeof RevealResult>;

export const ThanksInput = z.object({ text: z.string().trim().min(1).max(500) });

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
});
export type IdeasResult = z.infer<typeof IdeasResult>;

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

export const CATALOG_MAX_IMPORT = 50;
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
