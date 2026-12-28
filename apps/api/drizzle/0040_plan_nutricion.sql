CREATE TABLE "nutrition_weeks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"week_start" date NOT NULL,
	"active" jsonb,
	"proposal" jsonb,
	"generating_since" timestamp with time zone,
	"revisions" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "nutrition_goal" jsonb;--> statement-breakpoint
ALTER TABLE "nutrition_weeks" ADD CONSTRAINT "nutrition_weeks_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "nutrition_weeks_user_week_idx" ON "nutrition_weeks" USING btree ("user_id","week_start");