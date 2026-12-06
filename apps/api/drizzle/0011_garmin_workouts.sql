CREATE TABLE "garmin_workouts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"workout_id" uuid,
	"garmin_workout_id" text NOT NULL,
	"garmin_schedule_id" text,
	"date" date NOT NULL,
	"hash" text NOT NULL,
	"pushed_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "garmin_connections" ADD COLUMN "push_workouts" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "garmin_connections" ADD COLUMN "workouts_pushed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "garmin_connections" ADD COLUMN "workouts_error" text;--> statement-breakpoint
ALTER TABLE "garmin_workouts" ADD CONSTRAINT "garmin_workouts_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "garmin_workouts" ADD CONSTRAINT "garmin_workouts_workout_id_workouts_id_fk" FOREIGN KEY ("workout_id") REFERENCES "public"."workouts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "garmin_workouts_workout_idx" ON "garmin_workouts" USING btree ("workout_id");--> statement-breakpoint
CREATE INDEX "garmin_workouts_user_idx" ON "garmin_workouts" USING btree ("user_id");