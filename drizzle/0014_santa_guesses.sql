CREATE TABLE "santa_guesses" (
	"group_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"guess_id" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "santa_guesses_group_id_user_id_pk" PRIMARY KEY("group_id","user_id")
);
--> statement-breakpoint
ALTER TABLE "santa_guesses" ADD CONSTRAINT "santa_guesses_group_id_groups_id_fk" FOREIGN KEY ("group_id") REFERENCES "public"."groups"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "santa_guesses" ADD CONSTRAINT "santa_guesses_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "santa_guesses" ADD CONSTRAINT "santa_guesses_guess_id_users_id_fk" FOREIGN KEY ("guess_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;