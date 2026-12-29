ALTER TABLE "media" ADD COLUMN "moods" text[];--> statement-breakpoint
ALTER TABLE "media" ADD COLUMN "community_rating" real;--> statement-breakpoint
ALTER TABLE "media" ADD COLUMN "community_votes" integer;--> statement-breakpoint
ALTER TABLE "media" ADD CONSTRAINT "media_community_rating_range" CHECK ("media"."community_rating" BETWEEN 0 AND 10);--> statement-breakpoint
ALTER TABLE "media" ADD CONSTRAINT "media_community_votes_nonnegative" CHECK ("media"."community_votes" >= 0);