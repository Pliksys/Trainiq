CREATE TABLE "template_folders" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"name" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "template_folders" ADD CONSTRAINT "template_folders_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "template_folders_user_name_idx" ON "template_folders" USING btree ("user_id","name");--> statement-breakpoint
INSERT INTO "template_folders" ("user_id", "name") SELECT DISTINCT "user_id", "folder" FROM "workout_templates" WHERE "folder" IS NOT NULL;