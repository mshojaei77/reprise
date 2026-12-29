ALTER TABLE "collections" ADD COLUMN "collection_type" text DEFAULT 'manual' NOT NULL;--> statement-breakpoint
ALTER TABLE "collections" ADD COLUMN "smart_prompt" text;--> statement-breakpoint
ALTER TABLE "collections" ADD COLUMN "smart_spec" jsonb;--> statement-breakpoint
ALTER TABLE "collections" ADD COLUMN "refresh_policy" text DEFAULT 'manual' NOT NULL;--> statement-breakpoint
ALTER TABLE "collections" ADD COLUMN "frozen" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "collections" ADD COLUMN "last_refreshed_at" timestamp with time zone;--> statement-breakpoint
CREATE INDEX "collections_profile_type" ON "collections" USING btree ("profile_id","collection_type");--> statement-breakpoint
ALTER TABLE "collections" ADD CONSTRAINT "collections_type" CHECK ("collections"."collection_type" IN ('manual', 'smart'));--> statement-breakpoint
ALTER TABLE "collections" ADD CONSTRAINT "collections_refresh_policy" CHECK ("collections"."refresh_policy" IN ('manual', 'daily', 'weekly'));--> statement-breakpoint
ALTER TABLE "collections" ADD CONSTRAINT "collections_smart_prompt_length" CHECK ("collections"."smart_prompt" IS NULL OR length(trim("collections"."smart_prompt")) BETWEEN 1 AND 400);--> statement-breakpoint
ALTER TABLE "collections" ADD CONSTRAINT "collections_smart_definition" CHECK (
    ("collections"."collection_type" = 'manual' AND "collections"."smart_prompt" IS NULL AND "collections"."smart_spec" IS NULL)
    OR ("collections"."collection_type" = 'smart' AND "collections"."smart_prompt" IS NOT NULL AND "collections"."smart_spec" IS NOT NULL)
  );