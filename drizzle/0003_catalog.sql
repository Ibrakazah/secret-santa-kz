CREATE TABLE "catalog_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"url" text NOT NULL,
	"url_hash" text NOT NULL,
	"title" text DEFAULT '' NOT NULL,
	"image_url" text,
	"price" integer,
	"currency" text,
	"budget_band" text,
	"store" text,
	"tags" text[] DEFAULT '{}'::text[] NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"source" text DEFAULT 'parse' NOT NULL,
	"needs_recheck" boolean DEFAULT false NOT NULL,
	"added_by" uuid,
	"reviewed_by" uuid,
	"reports" integer DEFAULT 0 NOT NULL,
	"checked_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "catalog_status_ck" CHECK ("catalog_items"."status" in ('pending','approved','rejected'))
);
--> statement-breakpoint
CREATE TABLE "catalog_reports" (
	"item_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "catalog_reports_item_id_user_id_pk" PRIMARY KEY("item_id","user_id")
);
--> statement-breakpoint
ALTER TABLE "catalog_reports" ADD CONSTRAINT "catalog_reports_item_id_catalog_items_id_fk" FOREIGN KEY ("item_id") REFERENCES "public"."catalog_items"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "catalog_url_hash_uq" ON "catalog_items" USING btree ("url_hash");--> statement-breakpoint
CREATE INDEX "catalog_status_created_idx" ON "catalog_items" USING btree ("status","created_at","id");--> statement-breakpoint
CREATE INDEX "catalog_tags_gin" ON "catalog_items" USING gin ("tags");