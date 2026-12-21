CREATE TABLE "garmin_uploads" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"activity_id" uuid,
	"start_time" timestamp with time zone NOT NULL,
	"garmin_activity_id" text,
	"attempts" integer DEFAULT 0 NOT NULL,
	"uploaded_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "garmin_connections" ADD COLUMN "push_activities" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "garmin_connections" ADD COLUMN "push_activities_since" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "garmin_connections" ADD COLUMN "activities_error" text;--> statement-breakpoint
ALTER TABLE "garmin_uploads" ADD CONSTRAINT "garmin_uploads_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "garmin_uploads" ADD CONSTRAINT "garmin_uploads_activity_id_activities_id_fk" FOREIGN KEY ("activity_id") REFERENCES "public"."activities"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "garmin_uploads_activity_idx" ON "garmin_uploads" USING btree ("activity_id");--> statement-breakpoint
CREATE INDEX "garmin_uploads_user_idx" ON "garmin_uploads" USING btree ("user_id");