CREATE TYPE "public"."interaction_kind" AS ENUM('favorite_added', 'favorite_removed', 'rating_submitted', 'rating_updated', 'rating_removed', 'watchlist_added', 'watchlist_removed', 'watch_started', 'watch_completed', 'rewatch_started', 'rewatch_completed', 'not_interested', 'interest_restored', 'item_hidden', 'item_unhidden', 'recommendation_impression', 'recommendation_opened', 'rewatch_intent_submitted', 'rewatch_intent_removed', 'interaction_reverted');--> statement-breakpoint
CREATE TYPE "public"."media_kind" AS ENUM('movie', 'series', 'season', 'episode');--> statement-breakpoint
CREATE TABLE "interaction_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"sequence" integer GENERATED ALWAYS AS IDENTITY (sequence name "interaction_events_sequence_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"profile_id" uuid NOT NULL,
	"media_id" uuid NOT NULL,
	"kind" "interaction_kind" NOT NULL,
	"occurred_at" timestamp with time zone NOT NULL,
	"recorded_at" timestamp with time zone DEFAULT now() NOT NULL,
	"source" text NOT NULL,
	"context" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"idempotency_key" uuid NOT NULL,
	"schema_version" integer DEFAULT 1 NOT NULL,
	"reverts_event_id" uuid,
	CONSTRAINT "interaction_events_sequence_unique" UNIQUE("sequence"),
	CONSTRAINT "interaction_events_profile_idempotency_key" UNIQUE("profile_id","idempotency_key"),
	CONSTRAINT "interaction_events_profile_media_id_key" UNIQUE("profile_id","media_id","id"),
	CONSTRAINT "interaction_events_revert_once" UNIQUE("reverts_event_id"),
	CONSTRAINT "interaction_events_revert_target" CHECK (
    ("interaction_events"."kind" = 'interaction_reverted') = ("interaction_events"."reverts_event_id" IS NOT NULL)
    AND "interaction_events"."reverts_event_id" IS DISTINCT FROM "interaction_events"."id"
  )
);
--> statement-breakpoint
CREATE TABLE "media" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"kind" "media_kind" NOT NULL,
	"parent_id" uuid,
	"parent_kind" "media_kind",
	"ordinal" integer,
	"title" text NOT NULL,
	"overview" text,
	"release_date" date,
	"runtime_minutes" integer,
	CONSTRAINT "media_id_kind_key" UNIQUE("id","kind"),
	CONSTRAINT "media_parent_ordinal_key" UNIQUE("parent_id","ordinal"),
	CONSTRAINT "media_hierarchy" CHECK (
    ("media"."kind" IN ('movie', 'series') AND "media"."parent_id" IS NULL
      AND "media"."parent_kind" IS NULL AND "media"."ordinal" IS NULL)
    OR ("media"."kind" = 'season' AND "media"."parent_id" IS NOT NULL
      AND "media"."parent_kind" IS NOT NULL AND "media"."parent_kind" = 'series'
      AND "media"."ordinal" IS NOT NULL AND "media"."ordinal" >= 0)
    OR ("media"."kind" = 'episode' AND "media"."parent_id" IS NOT NULL
      AND "media"."parent_kind" IS NOT NULL AND "media"."parent_kind" = 'season'
      AND "media"."ordinal" IS NOT NULL AND "media"."ordinal" >= 1)
  ),
	CONSTRAINT "media_runtime_positive" CHECK ("media"."runtime_minutes" > 0)
);
--> statement-breakpoint
CREATE TABLE "media_identifiers" (
	"media_id" uuid NOT NULL,
	"kind" "media_kind" NOT NULL,
	"provider" text NOT NULL,
	"external_id" text NOT NULL,
	CONSTRAINT "media_identifier_external_key" UNIQUE("provider","kind","external_id"),
	CONSTRAINT "media_identifier_provider_key" UNIQUE("media_id","provider")
);
--> statement-breakpoint
CREATE TABLE "profiles" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "interaction_events" ADD CONSTRAINT "interaction_events_profile_id_profiles_id_fk" FOREIGN KEY ("profile_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "interaction_events" ADD CONSTRAINT "interaction_events_media_id_media_id_fk" FOREIGN KEY ("media_id") REFERENCES "public"."media"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "interaction_events" ADD CONSTRAINT "interaction_events_profile_id_media_id_reverts_event_id_interaction_events_profile_id_media_id_id_fk" FOREIGN KEY ("profile_id","media_id","reverts_event_id") REFERENCES "public"."interaction_events"("profile_id","media_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "media" ADD CONSTRAINT "media_parent_id_parent_kind_media_id_kind_fk" FOREIGN KEY ("parent_id","parent_kind") REFERENCES "public"."media"("id","kind") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "media_identifiers" ADD CONSTRAINT "media_identifiers_media_id_kind_media_id_kind_fk" FOREIGN KEY ("media_id","kind") REFERENCES "public"."media"("id","kind") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "interaction_events_profile_media_sequence" ON "interaction_events" USING btree ("profile_id","media_id","sequence");