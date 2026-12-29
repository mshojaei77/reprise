ALTER TYPE "public"."interaction_kind" ADD VALUE 'taste_signal_excluded';--> statement-breakpoint
ALTER TYPE "public"."interaction_kind" ADD VALUE 'taste_signal_included';--> statement-breakpoint
ALTER TABLE "interaction_state" ADD COLUMN "taste_excluded" boolean DEFAULT false NOT NULL;