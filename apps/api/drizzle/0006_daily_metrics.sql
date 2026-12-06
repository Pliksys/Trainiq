CREATE TABLE "daily_metrics" (
	"user_id" uuid NOT NULL,
	"date" date NOT NULL,
	"sleep_seconds" integer,
	"deep_sleep_seconds" integer,
	"light_sleep_seconds" integer,
	"rem_sleep_seconds" integer,
	"awake_sleep_seconds" integer,
	"sleep_score" integer,
	"sleep_start" text,
	"sleep_end" text,
	"body_battery_high" integer,
	"body_battery_low" integer,
	"resting_hr" integer,
	"hrv_last_night" real,
	"hrv_weekly_avg" real,
	"hrv_status" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "daily_metrics_user_id_date_pk" PRIMARY KEY("user_id","date")
);
--> statement-breakpoint
ALTER TABLE "garmin_connections" ADD COLUMN "last_wellness_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "daily_metrics" ADD CONSTRAINT "daily_metrics_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;