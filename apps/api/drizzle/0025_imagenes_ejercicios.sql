ALTER TABLE "exercise_videos" ALTER COLUMN "video_url" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "exercise_videos" ADD COLUMN "image_url" text;--> statement-breakpoint
ALTER TABLE "exercises" ADD COLUMN "images" jsonb DEFAULT '[]'::jsonb NOT NULL;