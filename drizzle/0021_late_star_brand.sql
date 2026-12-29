CREATE TABLE "recommendation_exposures" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"profile_id" uuid NOT NULL,
	"media_id" uuid NOT NULL,
	"impression_key" uuid NOT NULL,
	"surface" text NOT NULL,
	"source" text DEFAULT 'personalized' NOT NULL,
	"position" integer NOT NULL,
	"reason" text DEFAULT '' NOT NULL,
	"model_revision" text NOT NULL,
	"presented_at" timestamp with time zone DEFAULT now() NOT NULL,
	"opened_at" timestamp with time zone,
	CONSTRAINT "recommendation_exposures_profile_impression_key" UNIQUE("profile_id","impression_key"),
	CONSTRAINT "recommendation_exposures_surface_length" CHECK (length(trim("recommendation_exposures"."surface")) BETWEEN 1 AND 80),
	CONSTRAINT "recommendation_exposures_source_length" CHECK (length(trim("recommendation_exposures"."source")) BETWEEN 1 AND 80),
	CONSTRAINT "recommendation_exposures_position_range" CHECK ("recommendation_exposures"."position" BETWEEN 0 AND 500),
	CONSTRAINT "recommendation_exposures_reason_length" CHECK (length("recommendation_exposures"."reason") <= 500)
);
--> statement-breakpoint
ALTER TABLE "recommendation_exposures" ADD CONSTRAINT "recommendation_exposures_profile_id_profiles_id_fk" FOREIGN KEY ("profile_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recommendation_exposures" ADD CONSTRAINT "recommendation_exposures_media_id_media_id_fk" FOREIGN KEY ("media_id") REFERENCES "public"."media"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "recommendation_exposures_profile_time" ON "recommendation_exposures" USING btree ("profile_id","presented_at");--> statement-breakpoint
CREATE INDEX "recommendation_exposures_profile_media_time" ON "recommendation_exposures" USING btree ("profile_id","media_id","presented_at");