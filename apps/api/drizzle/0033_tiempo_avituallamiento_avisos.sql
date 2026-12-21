ALTER TABLE "events" ADD COLUMN "fueling" jsonb;--> statement-breakpoint
ALTER TABLE "push_settings" ADD COLUMN "last_alerts_on" date;--> statement-breakpoint
ALTER TABLE "push_settings" ADD COLUMN "alerts_sent" jsonb;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "weather_place" jsonb;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "fuel_products" jsonb;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "alert_settings" jsonb;