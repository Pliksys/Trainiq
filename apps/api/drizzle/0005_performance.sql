CREATE TABLE "activity_bests" (
	"activity_id" uuid PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"date" date NOT NULL,
	"family" text NOT NULL,
	"power" jsonb NOT NULL,
	"efforts" jsonb NOT NULL
);
--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "auto_thresholds" jsonb;--> statement-breakpoint
ALTER TABLE "activity_bests" ADD CONSTRAINT "activity_bests_activity_id_activities_id_fk" FOREIGN KEY ("activity_id") REFERENCES "public"."activities"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "activity_bests" ADD CONSTRAINT "activity_bests_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "activity_bests_user_date_idx" ON "activity_bests" USING btree ("user_id","date");