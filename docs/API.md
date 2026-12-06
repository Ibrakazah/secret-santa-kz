# API

Типы и zod-схемы — `src/shared/api.ts`. Все ответы JSON. Ошибка: `{ "error": { "code", "message", "details?" } }`.
Сессия — httpOnly-cookie `sid`. Все `/api/*` отдаются с `Cache-Control: no-store`. Превышение любого лимита ниже — 429 `rate_limited`. Изменяющие запросы с чужим `Origin` — 403, с типом тела не JSON (форма, `text/plain`) — 415; серверные маршруты по секрету (`/api/relay/*`, `/api/telegram/webhook`, `/api/cron*`) под эту проверку не попадают.

| Метод и путь | Кто | Тело | Ответ |
|---|---|---|---|
| GET `/api/health` | все | — | `{ok, db}`; 503 с `ok: false`, если база не отвечает |
| GET `/api/auth/config` | все | — | `AuthConfig` |
| POST `/api/auth/register` | все | `RegisterInput` | `Me`; 409 если почта занята; 100 в час на IP (общий счётчик с `mock-register`) |
| POST `/api/auth/login` | все | `LoginInput` | `Me`; 401 «Неверная почта или пароль»; 429: 10 попыток в минуту на пару IP + почта |
| GET `/api/auth/mock-users` | все (AUTH_MODE=mock) | — | `MockUser[]` |
| POST `/api/auth/mock-login` | все (mock) | `MockLoginInput` | `Me` |
| POST `/api/auth/mock-register` | все (mock) | `MockRegisterInput` | `Me` |
| POST `/api/auth/telegram` | все (нужен `TELEGRAM_BOT_TOKEN`, иначе 404) | `{initData: string}` (`TelegramAuthInput`) | `Me` + cookie `sid`; 401 при неверной подписи, `auth_date` старше часа (или позже чем на минуту вперёд), нет `user.id`, `user.is_bot`; 409 если этот Telegram привязан к демо-аккаунту; 409 и для ботов и удалённых аккаунтов; 429: 20 попыток за 10 мин на tg id и 60 неудачных проверок подписи за 10 мин на IP |
| POST `/api/auth/logout` | авториз. | — | 204 |
| GET `/api/me` | все | — | `Me`; без сессии 401, а с `?soft=1` — 200 `null` |
| PATCH `/api/me` | авториз. | `PatchMeInput` | `Me` |
| DELETE `/api/me` | авториз. | — | 204 |
| POST `/api/me/telegram` | авториз. | — | `TelegramLink` |
| POST `/api/me/telegram/test` | авториз. | — | 204: пробное сообщение в привязанный чат; без привязки 409, Telegram не принял — 502; 3 за 10 мин |
| POST `/api/me/password` | авториз. | `ChangePasswordInput` `{current, password}` | `Me`; неверный текущий — 400, у аккаунта без пароля — 409; остальные сессии закрываются; 10 в час (ADR-39) |
| POST `/api/auth/reset/request` | все | `ResetRequestInput` `{email}` | 204 всегда, есть ли такая почта и привязан ли Telegram — не видно; код (6 цифр, 15 мин) уходит в Telegram-бот; 3 в час на почту, 10 на IP |
| POST `/api/auth/reset/confirm` | все | `ResetConfirmInput` `{email, code, password}` | `Me` + новая сессия; неверный или просроченный код — 400, 5 попыток на код; 20 в час на IP |
| GET `/api/me/telegram` | авториз. | — | `{linked, configured}`; после входа через Mini App `linked: true` без кода |
| GET `/api/groups` | авториз. | — | `GroupSummary[]` |
| POST `/api/groups` | авториз. | `GroupInput` | `GroupDetail`; 30 в час |
| GET `/api/groups/:id` | участник | — | `GroupDetail` |
| PATCH `/api/groups/:id` | организатор | `PatchGroupInput` | `GroupDetail` |
| DELETE `/api/groups/:id` | организатор, open | — | 204 |
| GET `/api/invites/:code` | все | — | `InvitePreview` (`isMember` false без сессии); код — общий или личный из списка; 60 проверок за 10 мин на IP |
| POST `/api/invites/:code/join` | авториз. | — | `{groupId}`; после жеребьёвки 409 `already_drawn`; демо-аккаунт в чужую группу и обычный в демо-группу — 403; 60 за 10 мин на пользователя |
| DELETE `/api/groups/:id/members/:userId` | организатор (не себя) или сам (не организатор), open | — | 204 |
| POST `/api/groups/:id/invite/reset` | организатор, open | — | `GroupDetail` с новым кодом приглашения; после жеребьёвки 409 `already_drawn` |
| GET `/api/groups/:id/invites` | организатор | — | `InviteList`: список приглашённых по именам, у каждого личный код и `joined` (ADR-36) |
| POST `/api/groups/:id/invites/import` | организатор, open | `InviteImportInput` `{text}` | `InviteList` (`skipped` — строки, которые не разобраны или уже есть); не больше 500 человек в списке (400); 30 в час |
| DELETE `/api/groups/:id/invites/:inviteId` | организатор | — | `InviteList` |
| GET `/api/groups/:id/exclusions` | организатор | — | `ExclusionsBody` |
| PUT `/api/groups/:id/exclusions` | организатор, open | `ExclusionsBody` | `ExclusionsBody` |
| POST `/api/groups/:id/draw/check` | организатор | — | `DrawCheck` |
| POST `/api/groups/:id/draw` | организатор | — | `GroupDetail`; ошибки `draw_impossible` (details.blockers), `too_few_members`, `already_drawn` |
| POST `/api/groups/:id/draw/cancel` | организатор | — | `GroupDetail` (группа снова open; пары, чат и «Угадай Санту» стираются); до жеребьёвки и после раскрытия 409 `conflict`; 5 в час на группу |
| POST `/api/groups/:id/bots` | организатор, open | `BotInput` (`name?`) | 201 `Member` (`isBot: true`); без имени — из встроенного списка «Бот …»; больше 6 ботов — 409 `conflict`; после жеребьёвки — 409 `already_drawn`; ADR-22 |
| DELETE `/api/groups/:id/bots/:botId` | организатор, open | — | 204; чужой или не бот этой группы — 404 |
| GET `/api/groups/:id/wishlist` | участник (свой); с `?asBot=<botId>` — организатор, вишлист своего бота | — | `Wishlist` |
| PUT `/api/groups/:id/wishlist/meta` | участник (`?asBot=` — организатор для своего бота) | `WishlistMetaInput` | `Wishlist` |
| POST `/api/groups/:id/wishlist/items` | участник (`?asBot=`) | `WishItemInput` | 201 `WishItem`; больше 30 позиций — 400 |
| PATCH `/api/groups/:id/wishlist/items/:itemId` | участник (`?asBot=`) | `WishItemInput` | `WishItem` |
| DELETE `/api/groups/:id/wishlist/items/:itemId` | участник (`?asBot=`) | — | 204 |
| GET `/api/groups/:id/recipient` | даритель | — | `Recipient` (404 до жеребьёвки) |
| POST `/api/groups/:id/bought` | даритель | `FlagInput` | 204 |
| POST `/api/groups/:id/received` | получатель | `FlagInput` | 204 |
| GET `/api/groups/:id/santa` | получатель | — | `SantaInfo` |
| GET `/api/groups/:id/progress` | организатор | — | `Progress` (403 остальным); считает только живых участников — боты не входят |
| GET `/api/groups/:id/chat/:side?after=<seq>&read=1` | side = `recipient` (я дарю) / `santa` (мне дарят) | — | `ChatPage`, до 200 сообщений за раз; прочитанным тред считается только с `read=1` (фоновый опрос бейджей не читает за человека) |
| POST `/api/groups/:id/chat/:side` | то же | `SendMessageInput` | 201 `Message`; 20 в минуту |
| POST `/api/groups/:id/reveal/consent` | участник, до revealed | `FlagInput` | 204 |
| POST `/api/groups/:id/reveal/open` | организатор, drawn | `RevealOpenInput` | 204; раньше даты вручения без `confirmEarly` → 409 `conflict` |
| GET `/api/groups/:id/reveal` | участник, revealed | — | `RevealResult` |
| GET `/api/groups/:id/reveal/status` | участник | — | `RevealStatus` `{revealed, revealAt, secondsLeft, serverNow, revealedAt, drawn}`; для таймера обратного отсчёта |
| PUT `/api/groups/:id/wishlist/interests` | участник (`?asBot=`) | `InterestsInput` `{interestDetails}` | `Wishlist`; ответы опросника по интересам |
| POST `/api/groups/:id/chat/preview` | участник | `SendMessageInput` `{text}` | `ChatPreview` `{text, masked, hidden}`: что будет скрыто в тексте до отправки; ничего не сохраняется; 120 в минуту |
| GET `/api/groups/:id/recipient/suggestions` | даритель | — | `SuggestResult`; идеи по ответам получателя и бюджету группы, без ИИ |
| POST `/api/ideas` | авториз. | `SuggestInput` | `SuggestResult` `{ideas: SuggestedIdea[], source: 'db'|'builtin'}`; 120 в минуту |
| POST `/api/catalog/sync-ideas` | куратор | — | `IdeasSyncResult`; 401/403; 502 при пустом или сломанном источнике |
| POST `/api/groups/:id/thanks` | получатель, revealed | `ThanksInput` `{text, photo?}`; `photo` — JPEG в base64 (не передано — фото не меняется, `null` — убрать) | 204; до раскрытия 409 `not_revealed`; не JPEG по сигнатуре или битый base64 → 400; фото > 300 КБ → 413 |
| GET `/api/groups/:id/thanks/:thanksId/photo` | участник, revealed | — | `image/jpeg` (`nosniff`, `Cache-Control: private`); адрес берётся из `RevealPair.thanksPhotoUrl`, в JSON самого фото нет; не участник, чужой или несуществующий id → 404, до раскрытия 409 |
| POST `/api/groups/:id/remind` | организатор, drawn | — | 204 (не чаще раза в 10 мин, иначе 429) |
| POST `/api/groups/:id/recipient/ideas` | даритель | — | `IdeasResult` (`source`: cache / ai / fallback); ИИ — 5 раз в сутки на пользователя; при исчерпании этого или общих потолков (40 в сутки на IP, 300 на сайт) не 429, а запасной список (`fallback`); неудачный вызов модели личный счётчик не тратит |
| POST `/api/groups/:id/recipient/ideas/translate` | даритель | — | `IdeasResult` на языке Санты; для `ru` и без готовой русской подборки — 409; при лимите (20 в сутки) тоже 409 |
| GET `/api/groups/:id/delivery` | участник | — | `DeliveryState` `{mine, recipient, sent, incoming}`: мой пункт выдачи, пункт получателя (только Санте), моя посылка, входящая (без имени отправителя); ADR-38 |
| PUT `/api/groups/:id/delivery/me` | участник, до раскрытия | `DeliveryPrefInput` `{city, point, note?}` | `DeliveryState`; после раскрытия 409; 30 в час |
| DELETE `/api/groups/:id/delivery/me` | участник | — | `DeliveryState` |
| POST `/api/groups/:id/delivery/parcel` | даритель, drawn | `ParcelInput` `{place, code?, note?}` | `DeliveryState`; повторный вызов правит данные, ставит «куплено»; записка маскируется как чат; получатель ушёл или уже забрал — 409; 20 в час |
| DELETE `/api/groups/:id/delivery/parcel` | даритель, drawn | — | `DeliveryState`; забранную посылку не убрать (409) |
| POST `/api/groups/:id/delivery/received` | получатель | — | `DeliveryState`: код стирается, Санте уведомление, ставит «получено»; повтор — не ошибка; посылки нет — 404; работает и после раскрытия |
| GET `/api/groups/:id/pools` | участник | — | `PoolList`; получатель до раскрытия сбор не видит (ADR-37) |
| POST `/api/groups/:id/pools` | даритель, drawn | `PoolInput` | 201 `PoolList`; один сбор на получателя, повторно 409; 20 в час и 3 открытия в сутки на дарителя в группе |
| POST `/api/groups/:id/pools/:poolId/pledge` | участник, drawn | `PledgeInput` `{amount}` | `PoolList`; `0` — отказаться от взноса (если ведущий отметил «отдал», 409); после «куплено» 409 |
| POST `/api/groups/:id/pools/:poolId/paid` | ведущий сбора | `PoolPaidInput` `{userId, paid}` | `PoolList`; не ведущему 404 |
| POST `/api/groups/:id/pools/:poolId/status` | ведущий, drawn | `PoolStatusInput` `{status: collecting|bought}` | `PoolList` |
| DELETE `/api/groups/:id/pools/:poolId` | ведущий, drawn | — | `PoolList` |
| GET `/api/groups/:id/guess` | участник | — | `GuessState` (игра «Угадай Санту», ADR-43: `options`, моя догадка, сколько уже гадают) |
| PUT `/api/groups/:id/guess` | участник, drawn | `GuessInput` `{userId: uuid|null}` | `GuessState`; `null` — снять догадку; себя или чужого 400; до жеребьёвки и после раскрытия 409; 60 в час |
| GET `/api/groups/:id/elf` | даритель | — | `ElfPage` `{missions, left, canAsk}`; до жеребьёвки 404 (ADR-41) |
| POST `/api/groups/:id/elf` | даритель, drawn | `ElfAskInput` `{topic}` (3–140 знаков) | 201 `ElfPage` (`generic: true`, если ИИ недоступен и вопрос общий); эльф уже в пути или это 4-й — 409; 10 в сутки |
| GET `/api/groups/:id/elf/inbox` | получатель | — | `ElfInbox`: открытая анкета без темы |
| POST `/api/groups/:id/elf/:mid/answer` | получатель | `ElfAnswerInput` | 204; уже отвечено 409; не на все вопросы или неизвестный вариант 400; 20 в час |
| POST `/api/groups/:id/elf/:mid/skip` | получатель | — | 204 |
| POST `/api/unfurl` | авториз. | `UnfurlInput` | `UnfurlResult` (`source: 'relay'` — карточка от казахстанского ретранслятора, ADR-19); 60 в час на пользователя, 200 на IP, для Wildberries ещё 15 в час |
| GET `/api/img?u=<https-адрес>` | авториз. | — | картинка (тип по сигнатуре файла, svg не отдаётся); прокси для картинок вишлиста, чтобы владелец картинки не увидел IP Санты; не вышло — 404; 300 в час на пользователя, 300 МБ в сутки на IP и 2 ГБ на сайт |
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
| GET, POST `/api/cron` | `Authorization: Bearer CRON_SECRET` | — | `{ran: string[]}`; GET — для Vercel Cron (раз в сутки в 05:00 UTC), POST — для внешних пингеров; без секрета в env или с чужим — 401 |
| GET, POST `/api/cron/demo` | `Bearer CRON_SECRET` | — | `{ran}`: ночной (21:00 UTC) сброс общих демо-аккаунтов; работает только при `AUTH_MODE=mock` и `DEMO_RESET`, не чаще раза в 20 часов |
| POST `/api/telegram/webhook` | Telegram, заголовок `X-Telegram-Bot-Api-Secret-Token` = `TELEGRAM_WEBHOOK_SECRET` (иначе 401) | update | 200; обрабатываются только личные чаты. `/start join_КОД` → сообщение с кнопкой web_app на `/j/КОД`; `/start` → кнопка на главную; `/start ТОКЕН` и голый токен привязывают чат, как раньше |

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

## Telegram Mini App

Тот же адаптивный фронтенд, открытый внутри Telegram (кнопка меню бота и web_app-кнопки). Фронтенд берёт `Telegram.WebApp.initData` и шлёт `POST /api/auth/telegram`; дальше всё идёт по обычной cookie-сессии и тем же маршрутам. Сервер ищет пользователя по `users.tgChatId = user.id` (в личном чате chat id совпадает с user id) или создаёт нового: имя из `first_name` (до 40 знаков, без `@`), случайный аватар, без почты и пароля. Username и фото Telegram не сохраняются и не отдаются. Настройка бота после деплоя: `npm run tg:menu` (кнопка меню и команда `/start`).

## Единое раскрытие пар (revealAt)

`GroupInput`/`PatchGroupInput.revealAt` — ISO-время (nullable). `null` — по умолчанию 12:00 в часовом поясе группы в день `exchangeDate`. `Group.revealAt` — действующее время, `revealAtCustom` — задано ли вручную. Все пары раскрываются одновременно: лениво при любом запросе после времени и по `/api/cron`; переход `drawn -> revealed` атомарный и один раз, уведомления (лента и Telegram) создаются в той же транзакции с `dedupeKey reveal:<group>:<user>`. `POST /reveal/open` («Раскрыть сейчас») раскрывает немедленно. До раскрытия `GET /reveal` — 409 `not_revealed` с `details: {revealAt}` (без `secondsLeft`, чтобы ответ не зависел от пары); таймер — по `GET /reveal/status`. После раскрытия все участники видят всю цепочку, `someHidden` всегда false; `POST /reveal/consent` оставлен для совместимости и ничего не меняет. Время по умолчанию не бывает раньше жеребьёвки (+1 час); если к моменту жеребьёвки действующее время уже прошло, оно фиксируется как «жеребьёвка + 1 час». `PATCH` после жеребьёвки не принимает прошедшую дату вручения и сброс времени раскрытия на уже прошедшее (400); перенос жеребьёвки позже выбранного `revealAt` — тоже 400. Дата вручения проверяется как реальная календарная (`2027-02-31` → 400). Имя нельзя менять между жеребьёвкой и раскрытием (`PATCH /api/me` → 409).

## Анонимный чат

Сервер заменяет в сообщениях имена, ники, телефоны, почту, ссылки на мессенджеры и самопредставления на `▒▒▒`. Оригинал не хранится; сообщения пересчитываются при чтении (переименования, старые записи). `Message.masked: true` и `hidden` присутствуют только если что-то скрыто, иначе у сообщения ровно четыре поля. То же применяется к ответам ботов и превью уведомлений.

## Опросник и идеи

`interestDetails` — `{ [interestId]: { [questionId]: string | string[] } }`, ответы по вопросам из `src/shared/quiz.ts` (2-4 вопроса на интерес), текст до 120 символов, до 20 интересов; неизвестные интересы, вопросы и варианты молча отбрасываются. Хранятся в `memberships.interest_details`, видны Санте в `Recipient.wishlist.interestDetails`. Идеи: шаблоны по ответам (например, «Виниловая пластинка Queen») идут первыми со ссылками на Kaspi и Wildberries, затем общие идеи; учитываются бюджет и «что не дарить».

## База идей gift_ideas

`POST /api/catalog/sync-ideas` (куратор, до 12 в час) читает `IDEAS_SOURCE_URL` (по умолчанию `https://santa-ideas.vercel.app/api/data`; только https, запрос через `safeFetch`, 5 с, только этот хост). Импортируются статусы `new` и `keep`; `remove`/`fix`, неуместные и некорректные пропускаются; идемпотентно по `id`; исчезнувшие из источника строки удаляются; пустой источник — 502, таблица не меняется. Пока таблица пуста, подсказки используют встроенный список. Из консоли: `npm run sync:ideas`.
