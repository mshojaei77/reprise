ALTER TYPE "public"."interaction_kind" ADD VALUE 'watch_status_removed';--> statement-breakpoint
CREATE TABLE "personal_rating_import_conflicts" (
	"profile_id" uuid NOT NULL,
	"provider" text NOT NULL,
	"external_id" text NOT NULL,
	"source_hash" text NOT NULL,
	"personal_rating" real NOT NULL,
	"rated_at" date NOT NULL,
	"source_row" jsonb NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"detected_at" timestamp with time zone DEFAULT now() NOT NULL,
	"resolved_at" timestamp with time zone,
	CONSTRAINT "personal_rating_import_conflicts_profile_id_provider_external_id_source_hash_pk" PRIMARY KEY("profile_id","provider","external_id","source_hash"),
	CONSTRAINT "personal_rating_import_conflicts_rating_range" CHECK ("personal_rating_import_conflicts"."personal_rating" BETWEEN 1 AND 10),
	CONSTRAINT "personal_rating_import_conflicts_hash_length" CHECK (length("personal_rating_import_conflicts"."source_hash") = 64),
	CONSTRAINT "personal_rating_import_conflicts_status" CHECK ("personal_rating_import_conflicts"."status" IN ('pending', 'accepted', 'kept_local')),
	CONSTRAINT "personal_rating_import_conflicts_resolution" CHECK (("personal_rating_import_conflicts"."status" = 'pending') = ("personal_rating_import_conflicts"."resolved_at" IS NULL))
);
--> statement-breakpoint
ALTER TABLE "interaction_events" DROP CONSTRAINT "interaction_events_rating";--> statement-breakpoint
ALTER TABLE "interaction_state" ADD COLUMN "rating_updated_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "personal_rating_import_conflicts" ADD CONSTRAINT "personal_rating_import_conflicts_import_fk" FOREIGN KEY ("profile_id","provider","external_id") REFERENCES "public"."personal_rating_imports"("profile_id","provider","external_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "personal_rating_import_conflicts_review" ON "personal_rating_import_conflicts" USING btree ("profile_id","status","detected_at");--> statement-breakpoint
-- Keep the event ledger and viewing counts intact. Remove only invalid current
-- ratings and current completion labels that cannot satisfy the new invariant.
UPDATE "interaction_state"
SET "rating" = NULL, "rated_at" = NULL, "rating_source" = NULL, "rating_updated_at" = NULL
WHERE "rating" IS NOT NULL AND NOT ("rating" BETWEEN 1 AND 10);--> statement-breakpoint
UPDATE "interaction_state" AS state
SET "viewing_status" = NULL
FROM "media" AS title
WHERE title."id" = state."media_id"
  AND (
    (state."viewing_status" = 'finished' AND state."rating" IS NULL)
    OR (state."viewing_status" = 'abandoned' AND title."kind" = 'series'
      AND (state."rating" IS NULL OR state."rating" < 1 OR state."rating" > 4))
  );--> statement-breakpoint
UPDATE "interaction_state" AS state
SET "rating_updated_at" = latest."recorded_at"
FROM (
  SELECT DISTINCT ON (event."profile_id", event."media_id")
    event."profile_id", event."media_id", event."recorded_at"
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
  AND state."rating" IS NOT NULL;--> statement-breakpoint
ALTER TABLE "interaction_events" ADD CONSTRAINT "interaction_events_rating" CHECK (
    CASE WHEN "interaction_events"."kind" IN ('rating_submitted', 'rating_updated')
      THEN CASE WHEN jsonb_typeof("interaction_events"."context"->'rating') = 'number'
        THEN ("interaction_events"."context"->>'rating')::numeric BETWEEN 1 AND 10 ELSE false END
      ELSE true END
  ) NOT VALID;--> statement-breakpoint
ALTER TABLE "interaction_state" ADD CONSTRAINT "interaction_state_rating_range" CHECK ("interaction_state"."rating" IS NULL OR "interaction_state"."rating" BETWEEN 1 AND 10);--> statement-breakpoint
ALTER TABLE "interaction_state" ADD CONSTRAINT "interaction_state_finished_requires_rating" CHECK ("interaction_state"."viewing_status" <> 'finished' OR "interaction_state"."rating" IS NOT NULL);--> statement-breakpoint
CREATE OR REPLACE FUNCTION "public"."enforce_interaction_state_rating_invariant"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  title_kind "media_kind";
BEGIN
  SELECT "kind" INTO title_kind FROM "media" WHERE "id" = NEW."media_id";
  IF NEW."viewing_status" = 'finished' AND NEW."rating" IS NULL THEN
    RAISE EXCEPTION 'A finished title must have a valid personal rating'
      USING ERRCODE = '23514', CONSTRAINT = 'interaction_state_finished_requires_rating';
  END IF;
  IF title_kind = 'series' AND NEW."viewing_status" = 'abandoned'
    AND (NEW."rating" IS NULL OR NEW."rating" < 1 OR NEW."rating" > 4) THEN
    RAISE EXCEPTION 'A dropped series requires a personal rating from 1 to 4'
      USING ERRCODE = '23514', CONSTRAINT = 'interaction_state_dropped_requires_low_rating';
  END IF;
  RETURN NEW;
END;
$$;--> statement-breakpoint
CREATE TRIGGER "interaction_state_rating_invariant"
BEFORE INSERT OR UPDATE OF "media_id", "rating", "viewing_status"
ON "interaction_state"
FOR EACH ROW
EXECUTE FUNCTION "public"."enforce_interaction_state_rating_invariant"();
