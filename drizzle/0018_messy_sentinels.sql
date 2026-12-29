ALTER TYPE "public"."interaction_kind" ADD VALUE 'recommendation_snoozed';--> statement-breakpoint
ALTER TYPE "public"."interaction_kind" ADD VALUE 'recommendation_snooze_cleared';--> statement-breakpoint
ALTER TABLE "interaction_state" ADD COLUMN "snoozed_until" timestamp with time zone;