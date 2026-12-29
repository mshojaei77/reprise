CREATE TABLE "interaction_state" (
	"profile_id" uuid NOT NULL,
	"media_id" uuid NOT NULL,
	"favorite" boolean NOT NULL,
	"rating" real,
	"watchlisted" boolean NOT NULL,
	"not_interested" boolean NOT NULL,
	"hidden" boolean NOT NULL,
	"wants_to_rewatch" boolean NOT NULL,
	"watch_count" integer NOT NULL,
	"rewatch_count" integer NOT NULL,
	"last_watched_at" timestamp with time zone,
	CONSTRAINT "interaction_state_profile_id_media_id_pk" PRIMARY KEY("profile_id","media_id")
);
--> statement-breakpoint
ALTER TABLE "interaction_state" ADD CONSTRAINT "interaction_state_profile_id_profiles_id_fk" FOREIGN KEY ("profile_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "interaction_state" ADD CONSTRAINT "interaction_state_media_id_media_id_fk" FOREIGN KEY ("media_id") REFERENCES "public"."media"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "interaction_events" ADD CONSTRAINT "interaction_events_rating" CHECK (
    CASE WHEN "interaction_events"."kind" IN ('rating_submitted', 'rating_updated')
      THEN CASE WHEN jsonb_typeof("interaction_events"."context"->'rating') = 'number'
        THEN ("interaction_events"."context"->>'rating')::numeric BETWEEN 0 AND 10 ELSE false END
      ELSE true END
  );