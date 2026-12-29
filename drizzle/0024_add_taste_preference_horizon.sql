ALTER TABLE "taste_preferences" ADD COLUMN "horizon" text DEFAULT 'long_term' NOT NULL;--> statement-breakpoint
ALTER TABLE "taste_preferences" ADD COLUMN "expires_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "taste_preferences" ADD CONSTRAINT "taste_preferences_horizon" CHECK ("taste_preferences"."horizon" IN ('long_term', 'aspirational', 'temporary'));--> statement-breakpoint
ALTER TABLE "taste_preferences" ADD CONSTRAINT "taste_preferences_expiry" CHECK (("taste_preferences"."horizon" = 'long_term') = ("taste_preferences"."expires_at" IS NULL));