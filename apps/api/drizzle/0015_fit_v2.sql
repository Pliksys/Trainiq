ALTER TABLE "activities" ADD COLUMN "elevation_loss_m" double precision;--> statement-breakpoint
ALTER TABLE "activities" ADD COLUMN "fit_version" integer DEFAULT 1 NOT NULL;