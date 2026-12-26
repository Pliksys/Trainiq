ALTER TABLE "activities" ADD COLUMN "virtual" boolean DEFAULT false NOT NULL;--> statement-breakpoint
-- Las ya importadas: por el título (Garmin: «… Ciclismo virtual», «Ciclismo en sala»; o el de la app de rodillo).
UPDATE "activities" SET "virtual" = true
WHERE "sport" IN ('bike', 'mtb')
  AND "title" ~* 'virtual|rodillo|indoor|en sala|zwift|mapride|rouvy|mywhoosh|trainerroad|bkool|fulgaz';
--> statement-breakpoint
-- El rodillo no gasta neumáticos: se les quitan esos km.
DELETE FROM "activity_gear" ag
USING "activities" a, "gear" g
WHERE a."id" = ag."activity_id" AND g."id" = ag."gear_id" AND a."virtual" AND g."kind" = 'tyres';
