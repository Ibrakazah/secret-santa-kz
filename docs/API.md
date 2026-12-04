# API

Типы и zod-схемы — `src/shared/api.ts`. Все ответы JSON. Ошибка: `{ "error": { "code", "message", "details?" } }`.
Сессия — httpOnly-cookie `sid`. Все `/api/*` отдаются с `Cache-Control: no-store`.

| Метод и путь | Кто | Тело | Ответ |
|---|---|---|---|
| GET `/api/health` | все | — | `{ok, db}` |
| GET `/api/auth/config` | все | — | `AuthConfig` |
| POST `/api/auth/register` | все | `RegisterInput` | `Me`; 409 если почта занята |
| POST `/api/auth/login` | все | `LoginInput` | `Me`; 401 «Неверная почта или пароль»; 429 при переборе |
| GET `/api/auth/mock-users` | все (AUTH_MODE=mock) | — | `MockUser[]` |
| POST `/api/auth/mock-login` | все (mock) | `MockLoginInput` | `Me` |
| POST `/api/auth/mock-register` | все (mock) | `MockRegisterInput` | `Me` |
| POST `/api/auth/logout` | авториз. | — | 204 |
| GET `/api/me` | авториз. | — | `Me` (401 без сессии) |
| PATCH `/api/me` | авториз. | `PatchMeInput` | `Me` |
| DELETE `/api/me` | авториз. | — | 204 |
| POST `/api/me/telegram` | авториз. | — | `TelegramLink` |
| GET `/api/groups` | авториз. | — | `GroupSummary[]` |
| POST `/api/groups` | авториз. | `GroupInput` | `GroupDetail` |
| GET `/api/groups/:id` | участник | — | `GroupDetail` |
| PATCH `/api/groups/:id` | организатор | `PatchGroupInput` | `GroupDetail` |
| DELETE `/api/groups/:id` | организатор, open | — | 204 |
| GET `/api/invites/:code` | все | — | `InvitePreview` (`isMember` false без сессии) |
| POST `/api/invites/:code/join` | авториз. | — | `{groupId}`; после жеребьёвки 409 `already_drawn` |
| DELETE `/api/groups/:id/members/:userId` | организатор (не себя) или сам (не организатор), open | — | 204 |
| GET `/api/groups/:id/exclusions` | организатор | — | `ExclusionsBody` |
| PUT `/api/groups/:id/exclusions` | организатор, open | `ExclusionsBody` | `ExclusionsBody` |
| POST `/api/groups/:id/draw/check` | организатор | — | `DrawCheck` |
| POST `/api/groups/:id/draw` | организатор | — | `GroupDetail`; ошибки `draw_impossible` (details.blockers), `too_few_members`, `already_drawn` |
| POST `/api/groups/:id/bots` | организатор, open | `BotInput` (`name?`) | 201 `Member` (`isBot: true`); без имени — из встроенного списка «Бот …»; больше 6 ботов — 409 `conflict`; после жеребьёвки — 409 `already_drawn`; ADR-22 |
| DELETE `/api/groups/:id/bots/:botId` | организатор, open | — | 204; чужой или не бот этой группы — 404 |
| GET `/api/groups/:id/wishlist` | участник (свой); с `?asBot=<botId>` — организатор, вишлист своего бота | — | `Wishlist` |
| PUT `/api/groups/:id/wishlist/meta` | участник (`?asBot=` — организатор для своего бота) | `WishlistMetaInput` | `Wishlist` |
| POST `/api/groups/:id/wishlist/items` | участник (`?asBot=`) | `WishItemInput` | `WishItem` |
| PATCH `/api/groups/:id/wishlist/items/:itemId` | участник (`?asBot=`) | `WishItemInput` | `WishItem` |
| DELETE `/api/groups/:id/wishlist/items/:itemId` | участник (`?asBot=`) | — | 204 |
| GET `/api/groups/:id/recipient` | даритель | — | `Recipient` (404 до жеребьёвки) |
| POST `/api/groups/:id/bought` | даритель | `FlagInput` | 204 |
| POST `/api/groups/:id/received` | получатель | `FlagInput` | 204 |
| GET `/api/groups/:id/santa` | получатель | — | `SantaInfo` |
| GET `/api/groups/:id/progress` | организатор | — | `Progress` (403 остальным); считает только живых участников — боты не входят |
| GET `/api/groups/:id/chat/:side?after=<seq>` | side = `recipient` (я дарю) / `santa` (мне дарят) | — | `ChatPage` |
| POST `/api/groups/:id/chat/:side` | то же | `SendMessageInput` | `Message` |
| POST `/api/groups/:id/reveal/consent` | участник, до revealed | `FlagInput` | 204 |
| POST `/api/groups/:id/reveal/open` | организатор, drawn | `RevealOpenInput` | 204; раньше даты вручения без `confirmEarly` → 409 `conflict` |
| GET `/api/groups/:id/reveal` | участник, revealed | — | `RevealResult` |
| POST `/api/groups/:id/thanks` | получатель, revealed | `ThanksInput` | 204 |
| POST `/api/groups/:id/remind` | организатор, drawn | — | 204 (не чаще раза в 10 мин, иначе 429) |
| POST `/api/groups/:id/recipient/ideas` | даритель | — | `IdeasResult` |
| POST `/api/unfurl` | авториз. | `UnfurlInput` | `UnfurlResult` (`source: 'relay'` — карточка от казахстанского ретранслятора, ADR-19) |
| POST `/api/relay/claim` | `Bearer RELAY_TOKEN` (без токена в env — 404) | — | `{id, url}` или 204 (долгий опрос ≤ 5 с) |
| POST `/api/relay/result` | `Bearer RELAY_TOKEN` | `{id, result}` или `{id, error}` | `{ok, status}`; плохой результат → 400 |
| POST `/api/relay/push` | `Bearer RELAY_TOKEN` | `{items: [{url, result}]}` (≤ 100) | `{ok, stored}` |
| GET `/api/catalog?tags=a,b&budget=5to15k&limit&cursor` | авториз. | — | `CatalogPage`: только approved, сортировка по числу совпавших тегов, затем по свежести; `tags` — только из таксономии `src/shared/catalog.ts` (иначе 400), без `tags` — все approved; `minPrice` / `maxPrice` — границы цены в тенге (целые; карточки в другой валюте сравниваются по ориентировочному курсу, без цены не отсеиваются), в каждой карточке `priceKzt` — цена в тенге; `budget` — корзины через запятую (`under5k`, `5to15k`, `15to30k`, `over30k`), карточки без цены (корзины нет) под фильтр попадают; `limit` ≤ 60 (24); `cursor` — непрозрачная строка из `nextCursor` |
| POST `/api/catalog/import` | куратор | `CatalogImportInput` (`urls` 1…50) | `CatalogImportResult`: по строке на ссылку — `created` / `duplicate` (с существующей карточкой) / `invalid` (с причиной) / `later` (создана, но без данных или только с названием из адреса: повторить через recheck). Общий бюджет ≤ 8 с, разбор по 4 параллельно; лимит 1000 ссылок в час на куратора (429); дубликат отклонённой ссылки говорит об этом в `reason` |
| GET `/api/catalog/queue?status=pending&recheck=1&limit&cursor` | куратор | — | `CatalogQueuePage`: старые первыми, `status` = pending (по умолчанию) / approved / rejected / all, `recheck=1` — только «разобрать позже», `limit` ≤ 100 (50); курсор keyset — одобрение карточек не сдвигает страницы; `counts` — всего по статусам |
| PATCH `/api/catalog/:id` | куратор | `CatalogPatchInput` (title, price, currency, imageUrl, tags, status) | `CuratorItem`; 400 при неизвестном теге, `http://`-картинке, пустом названии; `approved` без названия или без тега «интерес»/«кому» — 400. Правка контента ставит `source: manual`; смена статуса пишет `reviewedBy`; повторное одобрение обнуляет счётчик жалоб, строки жалоб остаются (иммунитет). `needsRecheck` при смене статуса не сбрасывается. `pending` разрешён — это «вернуть в очередь» |
| POST `/api/catalog/:id/recheck` | куратор | — | `{item, refreshed}`: повторный разбор ссылки обновляет цену, корзину, `checkedAt`; `refreshed: false` — магазин снова отдал только название (цену не стираем) |
| POST `/api/catalog/recheck` | куратор | `{ids: uuid[≤50]}` | `{items, refreshed, left}`: то же пачкой в бюджете 8 с; `left` — сколько не успели (повторить). Лимит 300 в час |
| POST `/api/catalog/:id/report` | авториз. | — | `{ok, already, hidden}`: одна жалоба на пользователя; на третьей карточка уходит из выдачи в pending (`hidden: true`); на не опубликованную карточку 404; лимит 20 в час; в счётчик идут только жалобы аккаунтов старше 24 часов (остальные записываются, `hidden` всегда `false`) |
| GET `/api/notifications` | авториз. | — | `NotificationsPage` |
| POST `/api/notifications/read` | авториз. | `{ids?: string[]}` | 204 |
| POST `/api/cron` | `Authorization: Bearer CRON_SECRET` | — | `{ran: string[]}` |
| POST `/api/telegram/webhook` | Telegram | update | 200 |

## Только тенге

Группа всегда в `KZT`: `GroupInput.currency` принимает любое значение (старые клиенты шлют `RUB`/`USD`/`EUR`) и сохраняет `KZT`; во всех ответах `currency` групп — `KZT`. Колонка `groups.currency` осталась, миграция `0004_bots.sql` пересчитала бюджет старых групп в тенге. Цена позиции вишлиста в другой валюте при сохранении пересчитывается в тенге. `POST /api/unfurl` отдаёт цену в тенге: если магазин назвал другую валюту, `price` пересчитан по ориентировочному курсу `KZT_PER`, а `priceNote` — «≈ из 623 ₽ по ориентировочному курсу». ИИ-идеи считают бюджет в тенге.

## Боты-участники

Организатор может добавить до 6 ботов (`BOTS_MAX`), пока группа открыта, и заполнять им вишлисты, «что не дарить» и размеры (`?asBot=<botId>` на маршрутах вишлиста) — чтобы пройти все экраны в одиночку. Бот — строка `users` с `is_bot = true` и `bot_group_id` (группа, где он создан): без пароля, почты и сессий (`currentUser` ботов не признаёт, мок-вход только для `is_demo`), без Telegram и без уведомлений, не входит в `progress`. В жеребьёвке бот — обычный участник. После жеребьёвки только в парах самого организатора: бот-Санта организатора сам ничего не пишет (чтобы не выдать себя наличием сообщения) и «покупает» подарок после первого запроса к `/santa` (ответ первого запроса ещё `false`); бот-получатель организатора отвечает один раз на первое сообщение и отмечается «получил», когда организатор ставит «куплено». Тексты — заготовки, без ИИ. Всё остальное про ботов организатору недоступно (ADR-22).

## Каталог подарков

Таксономия тегов — `src/shared/catalog.ts` (закрытый список): интересы (id категорий опросника из `gifts.ts`: `coffee`, `books`, `games`, …), кому (`man`, `woman`, `teen`, `child`, `senior`, `couple`), повод (`newyear`, `birthday`, `universal`). Бюджетная корзина — не тег, а производная от цены в тенге: `under5k` < 5 000 ≤ `5to15k` < 15 000 ≤ `15to30k` < 30 000 ≤ `over30k`; валюты пересчитываются грубым курсом `KZT_PER`.

Куратор — пользователь, чей `id` (uuid) указан в переменной окружения `CURATOR_USER_IDS` (через запятую). Без переменной кураторов нет; по имени права не выдаются. Демо-аккаунты (`isDemo`) куратором быть не могут, даже если их id в списке: id публичны (`GET /api/auth/mock-users`), а в `mock`-режиме в них входит любой. Нужен id реального аккаунта (`GET /api/me`). `GET /api/me` отдаёт `isCurator`.

Ссылки: только `https`, без логина, порта и IP-адресов; внутренние имена (`localhost`, `*.internal`, `*.local`, имена без точки) отклоняются до любой сети; дальше сеть идёт через `safeFetch` (проверка адреса при соединении, редиректы, размер). Ссылка нормализуется как в кеше ретранслятора (`normalizeUrl`: без utm и фрагмента, у Kaspi без query), по её sha256 карточка уникальна. Для Kaspi, Ozon и прочих магазинов, закрытых от нашего сервера, прямой запрос не делается: берётся кеш ретранслятора (24 ч), при его отсутствии и живом агенте ставится задание (в пределах обычных лимитов очереди), а в карточку идёт название из адреса с пометкой `needsRecheck` — после того как агент положит карточку в кеш, `recheck` подтягивает цену и фото.

Переменные окружения: `CURATOR_USER_IDS` (кураторы), `OPENROUTER_API_KEY` / `AI_MODELS` (необязательно: ИИ-автотеги; без ключа или при ошибке — словарь `keywordTags`).

Начальная заливка: `DATABASE_URL=<прод> npm run seed:catalog` (читает `scripts/demo-urls.json`, идемпотентно).
