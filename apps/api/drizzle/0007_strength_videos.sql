CREATE TABLE "exercise_videos" (
	"user_id" uuid NOT NULL,
	"exercise_id" text NOT NULL,
	"video_url" text NOT NULL,
	CONSTRAINT "exercise_videos_user_id_exercise_id_pk" PRIMARY KEY("user_id","exercise_id")
);
--> statement-breakpoint
ALTER TABLE "workouts" ADD COLUMN "video_url" text;--> statement-breakpoint
ALTER TABLE "workouts" ADD COLUMN "strength_result" jsonb;--> statement-breakpoint
ALTER TABLE "exercise_videos" ADD CONSTRAINT "exercise_videos_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "exercise_videos" ADD CONSTRAINT "exercise_videos_exercise_id_exercises_id_fk" FOREIGN KEY ("exercise_id") REFERENCES "public"."exercises"("id") ON DELETE cascade ON UPDATE no action;