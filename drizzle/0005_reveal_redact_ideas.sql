CREATE TABLE "gift_ideas" (
	"id" text PRIMARY KEY NOT NULL,
	"cat" text NOT NULL,
	"title" text NOT NULL,
	"why" text DEFAULT '' NOT NULL,
	"min" integer,
	"max" integer,
	"q" text DEFAULT '' NOT NULL,
	"kind" text DEFAULT 'thing' NOT NULL,
	"status" text DEFAULT 'new' NOT NULL,
	"source" text DEFAULT 'santa-ideas' NOT NULL,
	"ord" integer DEFAULT 0 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "gift_ideas_kind_ck" CHECK ("gift_ideas"."kind" in ('thing','experience'))
);
--> statement-breakpoint
ALTER TABLE "groups" ADD COLUMN "reveal_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "memberships" ADD COLUMN "interest_details" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "messages" ADD COLUMN "masked" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
CREATE INDEX "gift_ideas_cat_idx" ON "gift_ideas" USING btree ("cat");