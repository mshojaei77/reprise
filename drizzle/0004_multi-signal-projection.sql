ALTER TABLE "interaction_state" ADD COLUMN "liked" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "interaction_state" ADD COLUMN "would_recommend" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "interaction_state" ADD COLUMN "viewing_status" text;