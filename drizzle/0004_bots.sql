ALTER TABLE "users" ADD COLUMN "is_bot" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "bot_group_id" uuid;
--> statement-breakpoint
-- «Только тенге»: бюджет старых групп в другой валюте пересчитываем по ориентировочным курсам (shared/stores.ts KZT_PER).
UPDATE "groups" SET "budget" = round("budget" * (case "currency" when 'RUB' then 5.5 when 'USD' then 500 when 'EUR' then 540 else 1 end))::int, "currency" = 'KZT' WHERE "currency" <> 'KZT';
