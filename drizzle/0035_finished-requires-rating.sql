-- Preserve the event ledger and watch counts, but require a personal rating for Finished state.
UPDATE "interaction_state"
SET "viewing_status" = NULL
WHERE "viewing_status" = 'finished' AND "rating" IS NULL;

ALTER TABLE "interaction_state" ADD CONSTRAINT "interaction_state_finished_requires_rating" CHECK ("interaction_state"."viewing_status" IS DISTINCT FROM 'finished' OR "interaction_state"."rating" IS NOT NULL);
