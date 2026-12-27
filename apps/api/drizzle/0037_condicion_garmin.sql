ALTER TABLE "garmin_connections" ADD COLUMN "fitness" jsonb;--> statement-breakpoint
ALTER TABLE "garmin_connections" ADD COLUMN "fitness_fetched_at" timestamp with time zone;