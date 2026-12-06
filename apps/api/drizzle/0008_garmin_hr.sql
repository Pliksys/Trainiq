ALTER TABLE "garmin_connections" ADD COLUMN "hr_thresholds" jsonb;--> statement-breakpoint
ALTER TABLE "garmin_connections" ADD COLUMN "hr_fetched_at" timestamp with time zone;