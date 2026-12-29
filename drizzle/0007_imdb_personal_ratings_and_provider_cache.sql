CREATE TABLE "media_provider_metadata" (
	"media_id" uuid NOT NULL,
	"provider" text NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"payload" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"attempt_count" integer DEFAULT 0 NOT NULL,
	"last_attempt_at" timestamp with time zone,
	"retry_after" timestamp with time zone,
	"fetched_at" timestamp with time zone,
		"last_error" text,
	CONSTRAINT "media_provider_metadata_media_id_provider_pk" PRIMARY KEY("media_id","provider")
);
--> statement-breakpoint
CREATE TABLE "personal_rating_imports" (
	"profile_id" uuid NOT NULL,
	"media_id" uuid,
	"provider" text NOT NULL,
	"external_id" text NOT NULL,
	"personal_rating" real NOT NULL,
	"rated_at" date NOT NULL,
	"source_row" jsonb NOT NULL,
	"source_hash" text NOT NULL,
	"status" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "personal_rating_imports_profile_id_provider_external_id_pk" PRIMARY KEY("profile_id","provider","external_id"),
	CONSTRAINT "personal_rating_imports_profile_media_provider_key" UNIQUE("profile_id","media_id","provider"),
	CONSTRAINT "personal_rating_imports_rating_range" CHECK ("personal_rating_imports"."personal_rating" BETWEEN 1 AND 10)
);
--> statement-breakpoint
ALTER TABLE "media" DROP CONSTRAINT "media_hierarchy";--> statement-breakpoint
ALTER TABLE "interaction_state" ADD COLUMN "rated_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "interaction_state" ADD COLUMN "rating_source" text;--> statement-breakpoint
ALTER TABLE "media" ADD COLUMN "release_year" integer;--> statement-breakpoint
ALTER TABLE "media" ADD COLUMN "original_title" text;--> statement-breakpoint
ALTER TABLE "media" ADD COLUMN "source_type" text;--> statement-breakpoint
ALTER TABLE "media" ADD COLUMN "imdb_rating_snapshot" real;--> statement-breakpoint
ALTER TABLE "media" ADD COLUMN "imdb_votes_snapshot" integer;--> statement-breakpoint
ALTER TABLE "media" ADD COLUMN "imdb_url" text;--> statement-breakpoint
ALTER TABLE "media" ADD COLUMN "community_rating_provider" text;--> statement-breakpoint
ALTER TABLE "media_provider_metadata" ADD CONSTRAINT "media_provider_metadata_media_id_media_id_fk" FOREIGN KEY ("media_id") REFERENCES "public"."media"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "personal_rating_imports" ADD CONSTRAINT "personal_rating_imports_profile_id_profiles_id_fk" FOREIGN KEY ("profile_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "personal_rating_imports" ADD CONSTRAINT "personal_rating_imports_media_id_media_id_fk" FOREIGN KEY ("media_id") REFERENCES "public"."media"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "media_provider_metadata_due" ON "media_provider_metadata" USING btree ("provider","status","retry_after");--> statement-breakpoint
CREATE INDEX "personal_rating_imports_profile_media" ON "personal_rating_imports" USING btree ("profile_id","media_id");--> statement-breakpoint
ALTER TABLE "media" ADD CONSTRAINT "media_release_year_range" CHECK ("media"."release_year" BETWEEN 1870 AND 9999);--> statement-breakpoint
ALTER TABLE "media" ADD CONSTRAINT "media_imdb_rating_range" CHECK ("media"."imdb_rating_snapshot" BETWEEN 0 AND 10);--> statement-breakpoint
ALTER TABLE "media" ADD CONSTRAINT "media_imdb_votes_nonnegative" CHECK ("media"."imdb_votes_snapshot" >= 0);--> statement-breakpoint
ALTER TABLE "media" ADD CONSTRAINT "media_hierarchy" CHECK (
    ("media"."kind" IN ('movie', 'series') AND "media"."parent_id" IS NULL
      AND "media"."parent_kind" IS NULL AND "media"."ordinal" IS NULL)
    OR ("media"."kind" = 'season' AND "media"."parent_id" IS NOT NULL
      AND "media"."parent_kind" IS NOT NULL AND "media"."parent_kind" = 'series'
      AND "media"."ordinal" IS NOT NULL AND "media"."ordinal" >= 0)
    OR ("media"."kind" = 'episode' AND "media"."parent_id" IS NOT NULL
      AND "media"."parent_kind" IS NOT NULL AND "media"."parent_kind" = 'season'
      AND "media"."ordinal" IS NOT NULL AND "media"."ordinal" >= 1)
    OR ("media"."kind" = 'episode' AND "media"."parent_id" IS NULL
      AND "media"."parent_kind" IS NULL AND "media"."ordinal" IS NULL
      AND "media"."source_type" = 'TV Episode')
   );
--> statement-breakpoint
UPDATE "interaction_state" AS state
SET "rated_at" = latest."occurred_at",
    "rating_source" = latest."source"
FROM (
  SELECT DISTINCT ON (event."profile_id", event."media_id")
    event."profile_id", event."media_id", event."occurred_at", event."source"
  FROM "interaction_events" AS event
  WHERE event."kind" IN ('rating_submitted', 'rating_updated')
    AND NOT EXISTS (
      SELECT 1 FROM "interaction_events" AS reverted
      WHERE reverted."reverts_event_id" = event."id"
    )
  ORDER BY event."profile_id", event."media_id", event."sequence" DESC
) AS latest
WHERE state."profile_id" = latest."profile_id"
  AND state."media_id" = latest."media_id"
  AND state."rating" IS NOT NULL
  AND state."rated_at" IS NULL;
