CREATE TABLE "creator_follows" (
	"profile_id" uuid NOT NULL,
	"role" text NOT NULL,
	"name" text NOT NULL,
	"name_key" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "creator_follows_profile_id_role_name_key_pk" PRIMARY KEY("profile_id","role","name_key"),
	CONSTRAINT "creator_follows_role" CHECK ("creator_follows"."role" IN ('actor', 'director', 'writer', 'studio')),
	CONSTRAINT "creator_follows_name" CHECK (length(trim("creator_follows"."name")) BETWEEN 1 AND 120 AND length(trim("creator_follows"."name_key")) BETWEEN 1 AND 120)
);
--> statement-breakpoint
ALTER TABLE "creator_follows" ADD CONSTRAINT "creator_follows_profile_id_profiles_id_fk" FOREIGN KEY ("profile_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "creator_follows_profile_role" ON "creator_follows" USING btree ("profile_id","role","name_key");