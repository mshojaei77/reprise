ALTER TYPE "public"."interaction_kind" ADD VALUE 'episode_completed';--> statement-breakpoint
ALTER TABLE "interaction_state" DROP CONSTRAINT "interaction_state_finished_requires_rating";