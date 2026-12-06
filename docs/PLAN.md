# Тайный Санта — PLAN (v2, после независимой критики)

> План на старте хакатона; фактическое устройство — README и DECISIONS.md.

> **Документ до реализации.** Это план, написанный до первой строки кода; часть деталей в коде решена иначе (один пакет вместо монорепо, React 19, scrypt вместо argon2, `pg` вместо `neon-serverless`). Что собрано на самом деле и почему — в [`README.md`](../README.md) и [`DECISIONS.md`](DECISIONS.md).

Вход: `CASE.md`, `SPEC.md`, `CHECKLIST.md`. Время — в часах от открытия (H0) до дедлайна (H56); реальное расписание подставить, когда будет известно.
Допущение по команде (уточнить): **3 человека + сессии Claude**. Роли: **Lead** (бэкенд-ядро, контракты, жеребьёвка), **Front** (весь `apps/web`), **Integr** (деплой, уведомления, ИИ, тесты).

Что изменилось после критики — в конце файла, раздел 8.

---

## 0. До H0 (подготовка без кода — правило «коммиты только в пределах 56 часов»)
**Бюджет — 0 ₸.** Платного сервера и ключа Anthropic нет; ИИ — через ограниченный ключ OpenRouter.
| Что | Зачем |
|---|---|
| Аккаунты Vercel (Hobby) и Neon (Free) через GitHub | Бесплатный хостинг без карты |
| Аккаунт cron-job.org | Бесплатный пинг `/api/cron` раз в минуту (у Vercel Hobby cron только раз в день) |
| Бот в @BotFather, токен | Telegram — основной канал уведомлений, бесплатно |
| Ключ OpenRouter: `OPENROUTER_API_KEY` из `~/claudemaxxing/видосы /.env` — скопировать в локальный `.env` проекта и в переменные Vercel | ИИ-идеи |
| Выбрать шрифт с кириллицей и казахскими буквами, набор из 12 CC0-аватаров (записать источники) | Дизайн в Фазе 0 без поиска |
| Репозиторий **не создаём**; эти документы в репо попадут в первом коммите на H0 как docs | Чистая история внутри окна |

Секреты — только в переменных Vercel и локальном `.env` (в `.gitignore`). Ключ OpenRouter общий с другим проектом, поэтому лимит расходов на нём ставим в кабинете OpenRouter.

---

## 1. Архитектура

### Стек
| Слой | Выбор | Почему |
|---|---|---|
| Фронт | React 18 + Vite + TS, React Router, TanStack Query, Tailwind | Быстро, типы общие с бэком |
| Бэк | Node 22 + Hono + Drizzle ORM | Лёгкий, тесты через `app.request()` без сети |
| База | Postgres 16: локально — docker compose, в CI — service container, прод — Neon Free через `drizzle-orm/neon-serverless` (Pool по WebSocket — поддерживает транзакции и `FOR UPDATE`) | Реальные блокировки; PGlite не используем — однопоточный, гонки не ловит |
| Вход | **Мок-вход** (`AUTH_MODE=mock`, см. ниже); вход по почте и паролю — отдельный шаг 1.1b, включается флагом | Сейчас скорость; перед сдачей решаем, нужен ли настоящий вход |
| Тесты | Vitest + fast-check; Playwright только смоук | — |
| Контракт | `packages/shared` — zod-схемы | Фронт и бэк параллельно |
| Хостинг | **Vercel Hobby** (SPA — статика, API — Hono через `hono/vercel` в одной функции) + **Neon Free** | Бесплатно; Vercel не засыпает, Neon просыпается за ~1 с |
| Фоновые задачи | `POST /api/cron` с `CRON_SECRET` — пингует cron-job.org раз в минуту; плюс «ленивый» запуск просроченных задач при каждом запросе к группе | Серверлесс не держит процессы и setInterval |
| Уведомления | **Telegram-бот — основной канал** + лента в приложении; почта — опционально через бесплатный Brevo (300 писем/день), если успеем | ТЗ: «push, почта или Telegram»; Telegram бесплатен и надёжен |
| ИИ | **OpenRouter** (OpenAI-совместимый API), `OPENROUTER_API_KEY`; модели по порядку в `AI_MODELS`: `anthropic/claude-haiku-5.5,deepseek/deepseek-v4.1-flash,google/gemma-4-31b-it:free` — передаём массивом `models`, OpenRouter сам переключает при ошибке | ~$0.0004 за запрос на Haiku; фолбэк без модели при любой ошибке |
| Язык UI | Только русский до H40; kk/en — по таблице срезов | `t()` с первого часа стоит 10–15% времени фронта |

### Структура репозитория (зоны файлов)
```
apps/api/src/
  index.ts            # Hono-приложение, /health; api/index.ts — адаптер hono/vercel             [Integr]
  cron.ts             # /api/cron: автожеребьёвка, напоминания, outbox                        [Integr]
  db/schema.ts, db/migrations/                                                         [Lead]
  http/               # trust proxy, no-store, ошибки, rate-limit                       [Lead]
  auth/               # регистрация, вход, сессии                                       [Lead → M]
  groups/             # группы, инвайты, участники, исключения                          [Lead → M]
  wishlist/                                                                             [Lead → M]
  draw/algorithm.ts   # ЧИСТЫЙ модуль                                                   [Lead · S]
  draw/service.ts     # транзакция, автожеребьёвка                                      [Lead · S]
  pairs/              # recipient, статусы, прогресс, чат, раскрытие                    [Lead → M]
  account/            # удаление аккаунта                                               [Lead → M]
  notify/             # outbox, email, telegram, лента, DTO-белый список                [Integr]
  jobs/               # cron: автожеребьёвка, напоминания, отправка outbox              [Integr]
  ai/  unfurl/                                                                          [Integr]
apps/api/test/        # интеграционные, анонимность, сквозной сценарий                  [Integr]
apps/web/src/                                                                           [Front]
packages/shared/src/  # контракты — меняет только Lead                                  [Lead]
e2e/smoke.spec.ts  scripts/seed-demo.ts                                                 [Integr]
```
В `packages/shared` и `db/schema.ts` пишет только Lead; остальные просят изменения в чате.

### Схема БД
```
users(id uuid pk, email text null, password_hash text null, name text, avatar text,
      tg_chat_id bigint null unique, deleted_at timestamptz null, created_at)
      unique index on lower(email) where deleted_at is null
sessions(id_hash text pk, user_id fk on delete cascade, expires_at)
groups(id uuid pk, name, budget int, currency text default 'KZT',
       draw_at timestamptz,            -- дата И время жеребьёвки
       exchange_date date, tz text,    -- tz берём из браузера при создании
       auto_draw bool default false, invite_code text unique, organizer_id fk,
       status enum('open','drawn','revealed'), drawn_at, revealed_at, created_at)
memberships(group_id, user_id, pk(group_id,user_id), joined_at, sizes text, dont_gift text,
       bought bool default false, received bool default false, reveal_consent bool default false,
       ghost bool default false)       -- аккаунт удалён после жеребьёвки
exclusions(group_id, user_a, user_b, CHECK (user_a < user_b), pk(group_id,user_a,user_b))
wishlist_items(id uuid pk, group_id, user_id, title, comment, url, image_url, price int null,
       currency null, position int, created_at)
assignments(id uuid pk,                -- непрозрачный id треда, наружу не отдаётся
       group_id, giver_id, receiver_id, created_at,
       unique(group_id,giver_id), unique(group_id,receiver_id),
       giver_last_read_seq int default 0, receiver_last_read_seq int default 0)
messages(assignment_id fk, seq int, from_giver bool, body text, created_at, pk(assignment_id, seq))
notifications(id uuid pk, user_id, group_id null, kind, title text, body text, link text,
       dedupe_key text unique null, channels text[], sent_email_at, sent_tg_at, read_at, created_at)
       -- outbox: пишется в той же транзакции, что и событие; cron досылает
thanks(assignment_id pk fk, text, created_at)
tg_link_tokens(token pk, user_id, expires_at, consumed_at)
rate_limits(key text pk, window_start timestamptz, count int)   -- серверлесс: лимиты в БД, не в памяти
ai_cache(wishlist_hash text pk, ideas jsonb, created_at)          -- одинаковый вишлист не тратит ключ повторно
```

### Инварианты анонимности (каждый покрыт тестом)
1. Таблицу `assignments` импортируют только `draw/`, `pairs/`, `account/`, `notify/events.ts`. Проверка grep в CI.
2. Пара наружу — только `GET /groups/:id/recipient` (сессия = даритель) и `GET /groups/:id/reveal` (после открытия, только пары с согласием дарителя).
3. Сообщения: `{seq, mine, text, at}`. Ни id автора, ни `assignment_id`, ни имени/аватара Санты. Курсор `after` — `seq` внутри своего треда.
4. Прогресс — только `{total, bought, received}` и только организатору. В `GroupDetail` нет поштучных статусов.
5. Получатель про Санту знает только `santaBought: bool`.
6. DTO уведомления — белый список `{id, kind, title, body, link, at, read}`. `link` для получателя — `/g/:groupId/santa`, без id. `dedupe_key` наружу не уходит.
7. Тексты уведомлений и писем получателю: «Новое сообщение от Тайного Санты» — без имени.
8. Чужая и несуществующая группа — одинаковый `404 not_found`.
9. Логи не пишут тела чата и пары.
10. Все ответы `/api/*` — `Cache-Control: no-store`. Service worker не кэширует API.
11. Удаление аккаунта после жеребьёвки не меняет пары (см. ниже) — иначе смена получателя раскрывает цепочку.
12. Группа из 3 человек: пары вычислимы математически (два возможных цикла). Жеребьёвка разрешена, UI предупреждает «для полной анонимности нужно 4+». Пишем в README.

### Клиентская изоляция аккаунтов
- При login/logout/register: `queryClient.clear()` + полная перезагрузка на `/`.
- Шапка всегда показывает имя и аватар текущего пользователя.
- Каждые 30 с и при фокусе вкладки `GET /me`; если `id` сменился (вход в другой вкладке) — перезагрузка.
- В README: «для проверки нескольких аккаунтов используйте разные браузеры или режим инкогнито».

### Мок-вход (`AUTH_MODE=mock`, по умолчанию сейчас)
- Экран `/auth`: сетка из 6 демо-пользователей (Алия, Бекзат, Дана, Ерлан, Жанар, Тимур) с аватарами — клик и ты вошёл. Ниже — «Новый тестовый пользователь»: имя + аватар, без почты и пароля.
- Демо-пользователи создаются идемпотентно при миграции (`seed-users`), у них `email = null`.
- Сессия — та же cookie, что и у настоящего входа. Всё остальное (права, анонимность, тесты) работает **по-настоящему**: мок заменяет только способ получить сессию.
- При `AUTH_MODE≠mock` мок-эндпоинты отвечают 404, а `/auth` показывает почту и пароль (шаг 1.1b).
- **Ограничение, о котором помним:** в мок-режиме любой может войти за любого демо-пользователя и увидеть его пару. Для разработки и демо это нормально; перед сдачей на КТ-2 решаем: оставить мок только для демо-аккаунтов и включить 1.1b для новых, или сдавать с моком и честно написать об этом в README.

### API-контракт (`packages/shared/src/api.ts`)
Ошибки `{error: {code, message}}`. Коды: `unauthorized`, `not_found`, `forbidden`, `validation`, `draw_impossible`, `already_drawn`, `too_few_members`, `rate_limited`, `conflict`.
URL в любых полях — zod `httpUrl`: только схемы `http:` и `https:`.

| Метод и путь | Кто | Тело → ответ |
|---|---|---|
| `GET /api/auth/mock-users` | все, только mock | `[{id, name, avatar}]` |
| `POST /api/auth/mock-login` | все, только mock | `{userId}` → `Me` + cookie |
| `POST /api/auth/mock-register` | все, только mock | `{name, avatar}` → `Me` + cookie |
| `POST /api/auth/register` | все, шаг 1.1b | `{email, password(8+), name, avatar}` → `Me` + cookie. Email — мягкая проверка (`x@y`) |
| `POST /api/auth/login` | все, шаг 1.1b | `{email, password}` → `Me`. Лимит 10/мин на (IP из `X-Forwarded-For`, email) |
| `POST /api/auth/logout` | авториз. | 204 |
| `GET /api/me` · `PATCH /api/me` | авториз. | `Me {id, name, avatar, email, telegramLinked}` · `{name?, avatar?}` |
| `DELETE /api/me` | авториз. | `{password}` → 204 |
| `POST /api/me/telegram` | авториз. | → `{url}`; повторная привязка того же чата к другому аккаунту переносит её («последний побеждает») |
| `POST /api/telegram/webhook` | Telegram | проверка секрет-заголовка |
| `POST /api/groups` | авториз. | `{name, budget, currency, drawAt, exchangeDate, tz, autoDraw}` → `GroupDetail`; организатор сразу участник |
| `GET /api/groups` | авториз. | `GroupSummary[]` |
| `GET /api/groups/:id` | участник | `GroupDetail {group, members[{userId,name,avatar,isOrganizer}], me{isOrganizer, hasRecipient, bought, received, revealConsent}}` |
| `PATCH /api/groups/:id` | организатор | `name, budget` — в `open`; `exchangeDate` — в любом статусе до `revealed` |
| `GET /api/invites/:code` | все | превью группы |
| `POST /api/invites/:code/join` | авториз. | `{groupId}`; не `open` → `409 already_drawn` |
| `DELETE /api/groups/:id/members/:userId` | организатор (не себя) или сам (не организатор), `open` | 204; чистит исключения и вишлист |
| `DELETE /api/groups/:id` | организатор, `open` | 204 |
| `GET/PUT /api/groups/:id/exclusions` | организатор, PUT только `open` | `{pairs: [[a,b]]}` |
| `POST /api/groups/:id/draw/check` | организатор | `{ok:true, warning?: 'small_group'}` или `{ok:false, reason, blockers:[{userId,name}]}` |
| `POST /api/groups/:id/draw` | организатор | `{status:'drawn'}` |
| `GET /api/groups/:id/wishlist` · `PUT …/wishlist/meta` · `POST/PATCH/DELETE …/wishlist/items[/:itemId]` | участник, свой | `Wishlist {items[], dontGift, sizes}` |
| `GET /api/groups/:id/recipient` | даритель | `{name, avatar, wishlist}`; до жеребьёвки 404 |
| `POST /api/groups/:id/bought` · `POST …/received` | даритель · получатель | `{value: bool}` |
| `GET /api/groups/:id/santa` | получатель | `{santaBought, santaGone: bool}` |
| `GET /api/groups/:id/progress` | организатор | `{total, bought, received}` |
| `GET /api/groups/:id/chat/:side?after=<seq>` | `side ∈ recipient \| santa` | `{messages: [{seq, mine, text, at}], unread}`; чтение двигает `last_read_seq` |
| `POST /api/groups/:id/chat/:side` | то же | `{text ≤ 1000}` → `Message`; лимит 20/мин |
| `POST /api/groups/:id/reveal/consent` | участник, до `revealed` | `{value}` |
| `POST /api/groups/:id/reveal/open` | организатор, `drawn` | `{confirmEarly?: bool}`; раньше `exchangeDate` — нужен `confirmEarly` |
| `GET /api/groups/:id/reveal` | участник, `revealed` | `{pairs: [{giver{name,avatar}, receiver{name,avatar}}], someHidden: bool}` — без числа скрытых |
| `POST /api/groups/:id/thanks` | получатель, `revealed` | `{text ≤ 500}`; в `GET /reveal` пара получает `thanks?` только если даритель дал согласие |
| `POST /api/groups/:id/remind` | организатор, `drawn` | «Напомнить сейчас» всем; не чаще 1 раза в 10 мин |
| `POST /api/groups/:id/recipient/ideas` | даритель | `{ideas: [{title, why, priceMin, priceMax, searchQuery}], source: 'ai'\|'cache'\|'fallback'}`; 5/день на пользователя |
| `POST /api/cron` | cron-job.org, заголовок `Authorization: Bearer CRON_SECRET` | автожеребьёвка, напоминания, досылка outbox → `{ran: [...]}` |
| `POST /api/unfurl` | авториз. | `{url}` → `{title?, imageUrl?, price?, currency?}` |
| `GET /api/notifications` · `POST /api/notifications/read` | авториз. | `{items: NotificationDTO[], unread}` · `{ids?}` |
| `GET /api/health` | все | `{ok, db, migration: '<последняя>'}` |

`NOW_OVERRIDE` — только при `NODE_ENV=test`.

### Алгоритм жеребьёвки (`draw/algorithm.ts`)
```ts
type DrawInput = { participants: string[]; exclusions: [string, string][]; rng: () => number };
type DrawResult =
  | { ok: true; pairs: { giver: string; receiver: string }[]; warning?: 'small_group' }
  | { ok: false; reason: 'too_few' | 'impossible'; blockers: string[] };
```
1. `n < 3` → `too_few`; `n = 3` → `warning: 'small_group'`.
2. Рёбра `giver → receiver`: `giver ≠ receiver`, пары нет в исключениях (симметрично).
3. Перемешать порядок дарителей и списки смежности `rng`-ом → алгоритм Куна → совершенное паросочетание. **Без** избегания взаимных пар: оно не требуется ТЗ и сужает множество исходов.
4. Неполное паросочетание → нарушение условия Холла: множество S дарителей из альтернирующего дерева непокрытой вершины, |N(S)| < |S| → `blockers = S`. UI: «Жеребьёвка невозможна: у {имена} не хватает допустимых получателей. Уберите часть исключений».
5. `rng` — на `crypto.randomInt`; в тестах сидированный.

**Транзакция (`draw/service.ts`):** `BEGIN; SELECT … FROM groups WHERE id=$1 FOR UPDATE;` проверить `status='open'`; **после блокировки** прочитать участников и исключения; алгоритм; `INSERT assignments`; `UPDATE status='drawn'`; `INSERT notifications` (outbox); `COMMIT`.
`join`, `leave`, `kick`, `PUT exclusions` берут `SELECT … FOR SHARE` на строку группы и перепроверяют `status='open'` — участник не может появиться без пары.
**Автожеребьёвка:** `/api/cron` раз в минуту и «лениво» при `GET /groups/:id` — группы с `auto_draw`, `status='open'`, `draw_at ≤ now()`, участников ≥ 3. Если невозможно — одно уведомление организатору (`dedupe_key = autodraw_fail:{group}`), `auto_draw` выключается.

### Удаление аккаунта (`account/`)
- Группы `open`: удалить membership, вишлист, исключения. Если пользователь организатор — роль переходит к самому раннему участнику, если участников нет — группа удаляется.
- Группы `drawn`/`revealed`: membership остаётся с `ghost=true`; пары и чат **не меняются**. Получатель удалённого видит `santaGone: true` («Ваш Санта удалил аккаунт — свяжитесь с организатором»); дарителю удалённого — «получатель удалил аккаунт». Организатор не видит, кто чей.
- `users`: email, хеш, имя, аватар, `tg_chat_id` → null / «Удалённый пользователь», `deleted_at`. Сессии удаляются. Вишлисты удаляются. Сообщения удалённого остаются текстом без автора (они и так без автора).

### Уведомления (`notify/`)
| Событие | Кому | Каналы | Текст (без имени Санты получателю) |
|---|---|---|---|
| Жеребьёвка прошла | все участники | лента + Telegram (если привязан) | «В группе «{группа}» определились пары — откройте вишлист своего получателя. Кто он — тайна до раскрытия» (ADR-44) |
| Новое сообщение | другая сторона треда | лента + Telegram; не чаще 1 раза в 10 мин на тред | получателю: «Тайный Санта написал вам»; дарителю: «{получатель} ответил(а)» |
| Скоро вручение | все | лента + Telegram | за 3 дня, за 1 день, в день в 10:00 по tz группы; из просроченных — только самое позднее |
| «Напомнить сейчас» | все | то же | «Напоминание от организатора: вручение {дата}» |
| Автожеребьёвка не удалась | организатор | лента + Telegram | с причиной |

Привязка Telegram — один тап: после входа баннер «Подключите Telegram, чтобы получать уведомления» → `t.me/<bot>?start=<token>` → «Start». Почта (Brevo Free) — канал №3, только если останется время.

Outbox: запись `notifications` в одной транзакции с событием. Сразу после ответа — попытка отправки через `waitUntil` (`@vercel/functions`); всё неотправленное досылает `/api/cron` раз в минуту, проставляет `sent_*_at`, ретраит.

---

## 2. План шагов

**Исп.:** S — сильная модель (главная сессия), M — Sonnet-сессия или сабагент. **ч** — часы.

### Фаза 0 — Каркас (H0–H3)
| # | Что | Готово, когда | Зона | Исп. | ч |
|---|---|---|---|---|---|
| 0.1 | Новый публичный репо, pnpm-монорепо, TS strict, ESLint, `.env.example`, `.gitignore` с `.env*`, docker compose с Postgres, docs из `cases/secret-santa/` | `pnpm i && pnpm -r typecheck` зелёный | корень | Integr · M | 0.5 |
| 0.2 | **Контракты** в `packages/shared` по таблице API | `pnpm -F shared typecheck`; каждый путь таблицы есть в `routes.ts` | shared | Lead · S | 1 |
| 0.3 | Drizzle-схема + миграции; тестовый хелпер «чистая БД на тест» на реальном Postgres | `pnpm -F api db:migrate` на пустой БД; `pnpm -F api test` проходит | api/db | Lead · M | 1 |
| 0.4 | Hono: `/api/health` с версией миграции, `trust proxy`, `no-store`; Vercel: `vercel.json` с rewrite всех не-`/api` путей на `index.html`, build `db:migrate && build`; Neon; `pnpm tg:webhook` — разовая установка webhook после деплоя; `/api/cron` с `CRON_SECRET` + задача в cron-job.org | `curl <prod>/api/health` → `{"ok":true,"db":true,"migration":"0001…"}`; `curl <prod>/j/ABC` → HTML; `curl -X POST <prod>/api/cron` без секрета → 401 | api/index, http, vercel.json | Integr · M | 2 |
| 0.5 | Web-каркас **с новогодней темой сразу**: токены Tailwind (палитра, шрифт, фон), компоненты Button/Card/Input/Sheet/Avatar/EmptyState, шапка с текущим пользователем, типизированный клиент, `queryClient.clear()` при смене аккаунта | прод-URL на телефоне выглядит празднично, без горизонтального скролла на 360 px | web | Front · M | 2 |
| 0.6 | CI: typecheck, lint, vitest на Postgres service container, gitleaks, grep-правило про `assignments` | зелёные проверки в PR | .github | Integr · M | 0.5 |

### Фаза 1 — Ходячий скелет (H3–H10) → КТ-1
Параллельно с H1 у Lead в отдельной сессии идёт **2.1 (алгоритм)** — он чистый, от БД не зависит.
| # | Что | Готово, когда | Зона | Исп. | ч |
|---|---|---|---|---|---|
| 1.1 | Auth API в мок-режиме: `mock-users`, `mock-login`, `mock-register`, logout, `GET/PATCH /me`; сид 6 демо-пользователей; cookie `HttpOnly; Secure; SameSite=Lax`; `requireAuth`. Мок-эндпоинты — 404 при `AUTH_MODE≠mock` | тесты: mock-login → `/me` отдаёт этого пользователя; `/me` без cookie → 401; при `AUTH_MODE=real` mock-эндпоинты → 404 | api/auth | Lead · M | 1 |
| 1.1b | (позже, решение на КТ-2) Настоящий вход: register/login по почте и паролю, `@node-rs/argon2`, лимит попыток в `rate_limits` | тесты: повтор email → 409; неверный пароль → 401; 11-я попытка → 429 | api/auth, web/auth | Lead · M + Front · M | 2 |
| 1.2 | Auth UI мок-режима: сетка демо-пользователей «войти как…», форма «Новый тестовый пользователь» (имя + выбор из 12 аватаров), профиль, выход | вход за Алию → выход → вход за Бекзата: данных Алии не видно; новый пользователь появляется в шапке | web/auth | Front · M | 1.5 |
| 1.3 | Groups API: create (организатор = участник), list, detail, invite preview, join, leave/kick, delete, patch; `FOR SHARE`; код 6 символов без 0/O/1/I | тесты: не-участник → 404; join дважды идемпотентен; пользователь в 2 группах; организатор не может выйти | api/groups | Lead · M | 3 |
| 1.4 | Groups UI: мои группы, создание (tz из браузера), страница группы, «Пригласить» (ссылка, код, QR, `navigator.share`), **поле «Ввести код» на главной**, `/j/:code` без входа → вход → возврат в группу | 2 браузера: создать → вступить по ссылке и по коду → оба видят участников | web/groups | Front · M | 3 |
| 1.5 | Wishlist API, только `http/https` в URL | тест: `javascript:` → 400; чужой вишлист напрямую недоступен | api/wishlist | Lead · M | 1.5 |
| 1.6 | Wishlist UI: позиции, «что не дарить», размеры; ссылки с `rel="noopener noreferrer"` | CRUD на телефоне 360 px | web/wishlist | Front · M | 2 |
| 1.7 | `POST draw` через `draw/service` (если 2.1 ещё не готов — временно перемешивание с проверкой самодарения), `GET recipient`, экран «Мой получатель» | 3 аккаунта на проде: каждый видит своего получателя | api/draw/service, api/pairs, web | Lead · S + Front · M | 1.5 |
| **КТ-1** | Playwright-смоук на проде, 3 контекста. **Здесь же фиксируем срезы** по таблице раздела 5 | `pnpm e2e:smoke --url=<prod>` зелёный | e2e | Integr · M | 1 |

### Фаза 2 — Весь MVP (H10–H28) → КТ-2
| # | Что | Готово, когда | Зона | Исп. | ч |
|---|---|---|---|---|---|
| 2.1 | **Алгоритм** (с H1, параллельно) | `vitest draw`: 5000 случайных случаев (n=3…30, исключения 0…60%) — биекция, нет самодарения, исключения соблюдены; n ≤ 8 — вердикт совпадает с полным перебором; крайние случаи: n=3 с одним исключением, «семья» из n−1, все исключены с одним | api/draw/algorithm | Lead · S | 3 |
| 2.2 | Исключения API + `draw/check` + UI: пара или «семья» (все попарно), предупреждение «маленькая группа», ошибка с именами | 4 человека, семья из 3 → «Проверить» называет имена | api/groups, web | Lead · M + Front · M | 3 |
| 2.3 | Конкурентность + автожеребьёвка по разделу «Транзакция» | тест на реальном Postgres: 2 параллельных `draw` → один набор; `join` во время `draw` → либо до, либо 409; `NOW_OVERRIDE` → автожеребьёвка срабатывает только при ≥ 3 | api/draw/service, api/jobs | Lead · S | 2 |
| 2.4 | Чат API: треды по `assignment_id`, `seq`, `unread`, лимиты | тесты: у получателя `mine:false` и нет полей автора; третий участник → 404; до жеребьёвки → 404 | api/pairs/chat | Lead · M | 2.5 |
| 2.5 | Чат UI: вкладки «Моему получателю» / «От Тайного Санты», опрос раз в 3 с, непрочитанные | 2 устройства: сообщение ≤ 5 с, подпись «Тайный Санта» | web/chat | Front · M | 3 |
| 2.6 | Статусы и прогресс: кнопки «Купил»/«Получил», плашка «Санта уже купил», кольцо прогресса у организатора | тест: `progress` у не-организатора → 403; в `GroupDetail` нет чужих статусов | api/pairs, web | Lead · M + Front · M | 3 |
| 2.7 | Уведомления по разделу «Уведомления»: outbox + `waitUntil` + досылка в `/api/cron`, Telegram-привязка одним тапом, лента и колокольчик, «Напомнить сейчас», напоминания | тест диспетчера с фейковым Telegram; вживую: привязка → жеребьёвка → сообщение в Telegram ≤ 1 мин | api/notify, api/jobs, web | Integr · M (S — тексты) | 5 |
| 2.8 | Раскрытие: согласие (блокируется после открытия), «Открыть раскрытие» сразу после жеребьёвки с подтверждением, экран пар + CSS-анимация переворота карточек | тест: без `confirmEarly` до даты → 409; пары без согласия не возвращаются; согласие после открытия → 409 | api/pairs/reveal, web | Lead · M + Front · M | 2.5 |
| 2.9 | Удаление аккаунта по разделу «Удаление аккаунта» + экран с вводом пароля | тесты: до жеребьёвки; после — пары не изменились, `santaGone` у получателя; удаление организатора в `open` передаёт роль | api/account, web | Lead · M | 1 |
| 2.10 | **Тест-набор анонимности**: группа из 5 после жеребьёвки и переписки; от имени каждого участника и организатора — все GET и POST-ответы, тела ошибок, `/notifications`, исходящие письма и Telegram-сообщения из фейков; оракул ищет пару (id и имя Санты в контексте получателя) везде, кроме `/recipient` самого дарителя и `/reveal` после открытия; IDOR: случайные uuid → 404; без cookie → 401 | `pnpm -F api test anonymity` зелёный в CI | api/test | Integr · S (оракул) | 2.5 |
| 2.11 | Сид демо: 6 тестовых аккаунтов, группа «До жеребьёвки» и «После жеребьёвки» с перепиской | `pnpm seed:demo` против прода; логины в README | scripts | Integr · M | 1 |
| 2.12 | Сквозной сценарий интеграционным тестом через `app.request()` (создание → исключение → жеребьёвка → чат → статусы → раскрытие → удаление) + смоук на проде | оба зелёные | api/test, e2e | Integr · M | 2 |
| **КТ-2** | Все пункты «минимум» в `CHECKLIST.md` зелёные; прогон на 2 реальных телефонах + 2 браузерах | чек-лист заполнен | — | все | 1 |

### Фаза 3 — Бонусы и полировка (H28–H44) → КТ-3, заморозка фич
| # | Что | Готово, когда | Зона | Исп. | ч |
|---|---|---|---|---|---|
| 3.1 | Полировка дизайна: снег (выкл. при `prefers-reduced-motion`), пустые состояния, иллюстрации, PWA-манифест и иконки (без кэша API) | скриншот 360 px без дефектов | web | Front · M | 3 |
| 3.2 | ИИ-идеи через OpenRouter: эндпоинт, промпт, zod, гардрейлы (цена ≤ бюджета, не из «что не дарить»), `max_tokens` 600, кэш по хешу вишлиста (`ai_cache`), 5/день на пользователя (`rate_limits`), фолбэк, eval на 5 вишлистах + кнопка в UI | `pnpm -F api eval:ideas` — 5/5 валидны, 0 нарушений; без ключа — `source:'fallback'`; повторный запрос — `source:'cache'` | api/ai, web | Integr · S (промпт) + Front · M | 3 |
| 3.3 | Автозаполнение: только OpenGraph + JSON-LD, защита (http/https, DNS → отказ для приватных/loopback/link-local, таймаут 5 с, ≤ 1 МБ, редиректы с повторной проверкой, ≤ 3) | фикстуры 2 сайтов; `127.0.0.1`, `169.254.169.254` → отказ; в демо — сайт, который точно отдаёт OG | api/unfurl, web | Integr · M | 1.5 |
| 3.4 | Раскрытие: благодарность Санте текстом, конфетти | сценарий на 4 аккаунтах | web, api/pairs | Front · M | 1.5 |
| 3.5 | kk/en: вынести строки в словарь, перевести, переключатель | скрипт сравнения словарей — 0 пропусков; казахский проверил носитель | web | Front · M | 3 |

### Фаза 4 — Заморозка и сдача (H44–H52)
| # | Что | Готово, когда | Исп. | ч |
|---|---|---|---|---|
| 4.1 | `/hard-review`, починка находок | нет открытых critical | S | 2 |
| 4.2 | Прогон глазами жюри по `CHECKLIST.md`: 4 устройства | всё красное разобрано | все | 1.5 |
| 4.3 | `/jury-readme`: ссылка, демо-аккаунты, «используйте разные браузеры», таблица «требование → код → как проверить», модель угроз (включая n=3 и удаление аккаунта), ИИ, ограничения, источники ассетов | README читается за 2 минуты | M | 1.5 |
| 4.4 | `/demo-capture`: видео 90 с | файл в README | M | 1 |
| 4.5 | `/submit-check`: чистый клон, запуск по README, gitleaks, тег `submission` | зелёный отчёт | M | 1 |
| 4.6 | Uptime-мониторинг на 10 дней, оплата хостинга на месяц | алерт приходит в Telegram | Integr | 0.5 |

---

## 3. Параллельность и критический путь
```
H0 ─ 0.1 ─ 0.2 контракты ─┬─ 0.3 ─ 1.1 ─ 1.3 ─ 1.5 ─ 1.7 ─ КТ-1 ─ 2.3 ─ 2.4 ─ 2.6 ─ 2.8 ─ 2.9 ─ КТ-2   [Lead]
                          ├─ 2.1 алгоритм (отдельная S-сессия с H1) ─────────┘
                          ├─ 0.5 тема ─ 1.2 ─ 1.4 ─ 1.6 ─ 1.7ui ─ 2.2ui ─ 2.5 ─ 2.6ui ─ 2.8ui ─ 3.1 ─ 3.4  [Front]
                          └─ 0.4 ─ 0.6 ─ 2.7 уведомления ─ 2.10 ─ 2.11 ─ 2.12 ─ 3.2 ─ 3.3          [Integr]
```
- Критический путь — бэкенд-ядро Lead; Lead делегирует CRUD-шаги M-сессиям и сам держит 0.2, 2.1, 2.3.
- Фронт до готовности API работает на фикстурах из zod-схем.

## 4. Сон
| Блок | Часы | Как |
|---|---|---|
| Ночь 1 | ~H12–H18 | спят по очереди; перед сном — `/overnight` на тесты и UI-мелочи в отдельной ветке |
| Ночь 2 | ~H36–H42 | все по 5 ч; бонусы, не готовые к H36, режем по таблице |

## 5. Время и срезы (одна таблица)
**Сумма:** Ф0 7 + Ф1 14.5 + Ф2 31.5 + Ф3 12 + Ф4 7.5 = **72.5 чел.-ч**, с запасом 30% — **~94 чел.-ч**. Настоящий вход (1.1b) — ещё +2 ч, если на КТ-2 решим его включать.
**Ресурс:** 3 человека × ~32 эффективных часа = 96 чел.-ч + параллельные сессии Claude. Нагрузка по ролям: Lead ≈ 23, Front ≈ 24, Integr ≈ 22 ч.

Срезы — строго в этом порядке. Решение фиксируем на КТ-1 и пересматриваем на КТ-2.
| Порядок | Что режем | Когда |
|---|---|---|
| 1 | 3.5 kk/en | если к H40 не всё зелёное, или команда из 2 человек |
| 2 | 3.4 благодарность и конфетти (анимация раскрытия из 2.8 остаётся) | если КТ-2 сдвинулась больше чем на 3 ч |
| 3 | 3.3 автозаполнение | там же |
| 4 | Почта через Brevo (канал №3) — не делаем вовсе, если к H36 не всё зелёное | — |
| 5 | 3.2 ИИ-идеи — до фолбэка без модели | если к H40 eval не зелёный |
| — | **Никогда не режем:** MVP раздела 3, тесты жеребьёвки и анонимности, дизайн из 0.5, README, деплой | — |

## 6. Критерии отказа
- **КТ-1 (H10):** нет скелета на проде → деплой — задача №1 для двоих; Vercel-функция с Hono не поднимается за час → Render Free (засыпает, но бесплатно) + Neon, в README — «первый запрос до 50 с».
- **H8:** алгоритм 2.1 не проходит сверку с перебором → в прод идёт перемешивание с перепроверкой + полный перебор с отсечениями для n ≤ 10 (дальше Кун без Холла и с общим текстом ошибки).
- **H24:** Telegram не доставляет → проверить webhook (`getWebhookInfo`); не помогло — переключить бота на long polling внутри `/api/cron` (`getUpdates` раз в минуту).
- **КТ-2 (H28):** MVP не весь зелёный → Фаза 3 сокращается до 3.1; остальное режем по таблице.

## 7. Что изменено
Удаление после жеребьёвки — «призрак» вместо перестановки пар (перестановка раскрывала цепочку). Изоляция аккаунтов в одном браузере и `no-store`. Автожеребьёвка выключена по умолчанию, учитывает время и минимум участников, напоминания не сыплются пачкой. Раскрытие доступно сразу после жеребьёвки с подтверждением. Треды — по непрозрачному `assignment_id` + `seq`; DTO уведомлений — белый список. Убрано избегание взаимных пар; предупреждение для групп из 3. `FOR SHARE` на join/leave/kick/exclusions; тесты гонок — на реальном Postgres вместо PGlite. Только `http/https` в URL. Railway: `X-Forwarded-For`, `@node-rs/argon2`, миграции и `setWebhook` при старте, SPA-fallback, версия миграции в health. Исправлена схема (CHECK вместо выражения в PK, без citext, курсоры прочтения, `ai_usage`). Оракул анонимности смотрит все ответы и исходящие уведомления. Вырезаны Web Push, вход через Telegram, фото в благодарности, полный Playwright-E2E, Lighthouse, резервный деплой. Почта — основной канал, outbox, «Напомнить сейчас». Новогодняя тема перенесена в Фазу 0. i18n — в конце, срезаемо. Подготовка до H0. Одна таблица срезов.

**v3 (бюджет 0):** мок-вход вместо почты и пароля (настоящий вход — шаг 1.1b, решение на КТ-2); Vercel Hobby + Neon Free вместо Railway; фоновые задачи через `/api/cron` + cron-job.org и `waitUntil`; лимиты в БД; Telegram — основной канал, почта — опционально; ИИ через OpenRouter с цепочкой моделей и кэшем; вопросы организаторам убраны.
