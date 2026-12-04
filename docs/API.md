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
| GET `/api/groups/:id/wishlist` | участник (свой) | — | `Wishlist` |
| PUT `/api/groups/:id/wishlist/meta` | участник | `WishlistMetaInput` | `Wishlist` |
| POST `/api/groups/:id/wishlist/items` | участник | `WishItemInput` | `WishItem` |
| PATCH `/api/groups/:id/wishlist/items/:itemId` | участник | `WishItemInput` | `WishItem` |
| DELETE `/api/groups/:id/wishlist/items/:itemId` | участник | — | 204 |
| GET `/api/groups/:id/recipient` | даритель | — | `Recipient` (404 до жеребьёвки) |
| POST `/api/groups/:id/bought` | даритель | `FlagInput` | 204 |
| POST `/api/groups/:id/received` | получатель | `FlagInput` | 204 |
| GET `/api/groups/:id/santa` | получатель | — | `SantaInfo` |
| GET `/api/groups/:id/progress` | организатор | — | `Progress` (403 остальным) |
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
| GET `/api/notifications` | авториз. | — | `NotificationsPage` |
| POST `/api/notifications/read` | авториз. | `{ids?: string[]}` | 204 |
| POST `/api/cron` | `Authorization: Bearer CRON_SECRET` | — | `{ran: string[]}` |
| POST `/api/telegram/webhook` | Telegram | update | 200 |
