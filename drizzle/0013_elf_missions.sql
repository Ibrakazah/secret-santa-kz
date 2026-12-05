CREATE TABLE "elf_missions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"assignment_id" uuid NOT NULL,
	"topic" text NOT NULL,
	"questions" jsonb NOT NULL,
	"target" integer NOT NULL,
	"answers" jsonb,
	"report" text,
	"status" text DEFAULT 'asked' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"answered_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "elf_missions" ADD CONSTRAINT "elf_missions_assignment_id_assignments_id_fk" FOREIGN KEY ("assignment_id") REFERENCES "public"."assignments"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "elf_assign_idx" ON "elf_missions" USING btree ("assignment_id","created_at");