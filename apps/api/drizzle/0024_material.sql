CREATE TABLE "activity_gear" (
	"activity_id" uuid NOT NULL,
	"gear_id" uuid NOT NULL,
	CONSTRAINT "activity_gear_activity_id_gear_id_pk" PRIMARY KEY("activity_id","gear_id")
);
--> statement-breakpoint
CREATE TABLE "gear" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"default_sport" text,
	"brand" text,
	"model" text,
	"name" text,
	"purchased_on" date,
	"start_km" double precision DEFAULT 0 NOT NULL,
	"max_km" double precision,
	"notify_km" double precision,
	"notified_at" timestamp with time zone,
	"retired_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "activity_gear" ADD CONSTRAINT "activity_gear_activity_id_activities_id_fk" FOREIGN KEY ("activity_id") REFERENCES "public"."activities"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "activity_gear" ADD CONSTRAINT "activity_gear_gear_id_gear_id_fk" FOREIGN KEY ("gear_id") REFERENCES "public"."gear"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gear" ADD CONSTRAINT "gear_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "activity_gear_gear_idx" ON "activity_gear" USING btree ("gear_id");--> statement-breakpoint
CREATE INDEX "gear_user_idx" ON "gear" USING btree ("user_id");