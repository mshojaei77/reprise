CREATE TABLE "artwork_jobs" (
	"asset_key" text PRIMARY KEY NOT NULL,
	"source_url" text NOT NULL,
	"provider" text NOT NULL,
	"asset_type" text DEFAULT 'unknown' NOT NULL,
	"media_id" uuid,
	"status" text DEFAULT 'pending' NOT NULL,
	"priority" integer DEFAULT 50 NOT NULL,
	"attempt_count" integer DEFAULT 0 NOT NULL,
	"next_attempt_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_attempt_at" timestamp with time zone,
	"available_at" timestamp with time zone,
	"content_hash" text,
	"last_error" text,
	"repair_id" uuid,
	"requested_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "artwork_jobs_key_hash" CHECK ("artwork_jobs"."asset_key" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "artwork_jobs_source_length" CHECK (length("artwork_jobs"."source_url") BETWEEN 1 AND 2048),
	CONSTRAINT "artwork_jobs_provider" CHECK ("artwork_jobs"."provider" IN ('tmdb', 'omdb', 'fanart', 'tvmaze', 'trakt', 'mal')),
	CONSTRAINT "artwork_jobs_asset_type" CHECK ("artwork_jobs"."asset_type" IN ('poster', 'backdrop', 'portrait', 'logo', 'story', 'episode', 'unknown')),
	CONSTRAINT "artwork_jobs_status" CHECK ("artwork_jobs"."status" IN ('not_requested', 'pending', 'downloading', 'available', 'temporarily_failed', 'provider_unavailable', 'not_found', 'corrupted', 'authentication_required', 'permission_required')),
	CONSTRAINT "artwork_jobs_priority_range" CHECK ("artwork_jobs"."priority" BETWEEN 0 AND 1000),
	CONSTRAINT "artwork_jobs_attempts_nonnegative" CHECK ("artwork_jobs"."attempt_count" >= 0)
);
--> statement-breakpoint
ALTER TABLE "artwork_jobs" ADD CONSTRAINT "artwork_jobs_media_id_media_id_fk" FOREIGN KEY ("media_id") REFERENCES "public"."media"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "artwork_jobs_due" ON "artwork_jobs" USING btree ("status","next_attempt_at","priority","requested_at");--> statement-breakpoint
CREATE INDEX "artwork_jobs_provider_status" ON "artwork_jobs" USING btree ("provider","status","next_attempt_at");--> statement-breakpoint
CREATE INDEX "artwork_jobs_repair" ON "artwork_jobs" USING btree ("repair_id","status");