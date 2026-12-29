ALTER TABLE "collections" DROP CONSTRAINT "collections_type";--> statement-breakpoint
ALTER TABLE "collections" DROP CONSTRAINT "collections_smart_definition";--> statement-breakpoint
ALTER TABLE "collections" ADD COLUMN "pinned" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "collections" ADD COLUMN "archived" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "collections" ADD CONSTRAINT "collections_type" CHECK ("collections"."collection_type" IN ('manual', 'smart', 'mix'));--> statement-breakpoint
ALTER TABLE "collections" ADD CONSTRAINT "collections_smart_definition" CHECK (
    ("collections"."collection_type" = 'manual' AND "collections"."smart_prompt" IS NULL AND "collections"."smart_spec" IS NULL)
    OR ("collections"."collection_type" IN ('smart', 'mix') AND "collections"."smart_prompt" IS NOT NULL AND "collections"."smart_spec" IS NOT NULL)
  );