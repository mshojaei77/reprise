CREATE TABLE "artwork_selections" (
	"profile_id" uuid NOT NULL,
	"media_id" uuid NOT NULL,
	"asset_type" text NOT NULL,
	"provider" text NOT NULL,
	"source_url" text NOT NULL,
	"attribution" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "artwork_selections_profile_id_media_id_asset_type_pk" PRIMARY KEY("profile_id","media_id","asset_type"),
	CONSTRAINT "artwork_selections_type" CHECK ("artwork_selections"."asset_type" IN ('poster', 'backdrop', 'logo')),
	CONSTRAINT "artwork_selections_provider" CHECK ("artwork_selections"."provider" IN ('tmdb', 'omdb', 'fanart')),
	CONSTRAINT "artwork_selections_source_length" CHECK (length("artwork_selections"."source_url") BETWEEN 1 AND 2048)
);
--> statement-breakpoint
ALTER TABLE "artwork_selections" ADD CONSTRAINT "artwork_selections_profile_id_profiles_id_fk" FOREIGN KEY ("profile_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "artwork_selections" ADD CONSTRAINT "artwork_selections_media_id_media_id_fk" FOREIGN KEY ("media_id") REFERENCES "public"."media"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "artwork_selections_media_type" ON "artwork_selections" USING btree ("media_id","asset_type");