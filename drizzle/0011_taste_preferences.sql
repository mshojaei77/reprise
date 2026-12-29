CREATE TABLE "taste_preferences" (
	"profile_id" uuid NOT NULL,
	"dimension" text NOT NULL,
	"value" text NOT NULL,
	"state" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "taste_preferences_profile_id_dimension_value_pk" PRIMARY KEY("profile_id","dimension","value"),
	CONSTRAINT "taste_preferences_dimension" CHECK ("taste_preferences"."dimension" IN ('genre', 'subgenre', 'theme', 'combination', 'mediaType', 'language', 'era', 'creator')),
	CONSTRAINT "taste_preferences_value_not_empty" CHECK (length(trim("taste_preferences"."value")) BETWEEN 1 AND 120),
	CONSTRAINT "taste_preferences_state" CHECK ("taste_preferences"."state" IN ('strong', 'interested', 'neutral', 'less', 'excluded'))
);
--> statement-breakpoint
ALTER TABLE "taste_preferences" ADD CONSTRAINT "taste_preferences_profile_id_profiles_id_fk" FOREIGN KEY ("profile_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "taste_preferences_profile_state" ON "taste_preferences" USING btree ("profile_id","state");