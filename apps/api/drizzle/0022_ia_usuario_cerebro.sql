CREATE TABLE "cerebro_files" (
	"user_id" uuid NOT NULL,
	"path" text NOT NULL,
	"content" text NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "cerebro_files_user_id_path_pk" PRIMARY KEY("user_id","path")
);
--> statement-breakpoint
CREATE TABLE "cerebro_versions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"path" text NOT NULL,
	"content" text,
	"author" text NOT NULL,
	"message" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "ai_analysis_model" text;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "ai_plan_model" text;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "ai_key_enc" text;--> statement-breakpoint
ALTER TABLE "cerebro_files" ADD CONSTRAINT "cerebro_files_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cerebro_versions" ADD CONSTRAINT "cerebro_versions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "cerebro_versions_user_idx" ON "cerebro_versions" USING btree ("user_id","path","created_at");