CREATE TABLE "movie_night_votes" (
	"blend_id" uuid NOT NULL,
	"profile_id" uuid NOT NULL,
	"media_id" uuid NOT NULL,
	"vote" text NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "movie_night_votes_blend_id_profile_id_media_id_pk" PRIMARY KEY("blend_id","profile_id","media_id"),
	CONSTRAINT "movie_night_votes_value" CHECK ("movie_night_votes"."vote" IN ('yes', 'maybe', 'veto'))
);
--> statement-breakpoint
ALTER TABLE "movie_night_votes" ADD CONSTRAINT "movie_night_votes_blend_id_profile_blends_id_fk" FOREIGN KEY ("blend_id") REFERENCES "public"."profile_blends"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "movie_night_votes" ADD CONSTRAINT "movie_night_votes_profile_id_profiles_id_fk" FOREIGN KEY ("profile_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "movie_night_votes" ADD CONSTRAINT "movie_night_votes_media_id_media_id_fk" FOREIGN KEY ("media_id") REFERENCES "public"."media"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "movie_night_votes_blend_media" ON "movie_night_votes" USING btree ("blend_id","media_id");