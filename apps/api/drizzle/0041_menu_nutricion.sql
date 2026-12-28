CREATE TABLE "nutrition_menus" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"week_start" date NOT NULL,
	"text" text DEFAULT '' NOT NULL,
	"people" integer DEFAULT 2 NOT NULL,
	"items" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"generating_since" timestamp with time zone,
	"error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "nutrition_menus" ADD CONSTRAINT "nutrition_menus_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "nutrition_menus_user_week_idx" ON "nutrition_menus" USING btree ("user_id","week_start");