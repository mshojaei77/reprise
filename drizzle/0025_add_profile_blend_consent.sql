CREATE TABLE "profile_blend_invites" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"inviter_profile_id" uuid NOT NULL,
	"code_hash" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"accepted_by_profile_id" uuid,
	"accepted_at" timestamp with time zone,
	"revoked_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "profile_blend_invites_code_hash" UNIQUE("code_hash"),
	CONSTRAINT "profile_blend_invites_code_hash_length" CHECK (length("profile_blend_invites"."code_hash") = 64),
	CONSTRAINT "profile_blend_invites_two_party_acceptance" CHECK (
    ("profile_blend_invites"."accepted_by_profile_id" IS NULL) = ("profile_blend_invites"."accepted_at" IS NULL)
    AND "profile_blend_invites"."accepted_by_profile_id" IS DISTINCT FROM "profile_blend_invites"."inviter_profile_id"
  )
);
--> statement-breakpoint
CREATE TABLE "profile_blends" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"profile_a_id" uuid NOT NULL,
	"profile_b_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"revoked_at" timestamp with time zone,
	CONSTRAINT "profile_blends_pair" UNIQUE("profile_a_id","profile_b_id"),
	CONSTRAINT "profile_blends_distinct_profiles" CHECK ("profile_blends"."profile_a_id" <> "profile_blends"."profile_b_id")
);
--> statement-breakpoint
ALTER TABLE "profile_blend_invites" ADD CONSTRAINT "profile_blend_invites_inviter_profile_id_profiles_id_fk" FOREIGN KEY ("inviter_profile_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "profile_blend_invites" ADD CONSTRAINT "profile_blend_invites_accepted_by_profile_id_profiles_id_fk" FOREIGN KEY ("accepted_by_profile_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "profile_blends" ADD CONSTRAINT "profile_blends_profile_a_id_profiles_id_fk" FOREIGN KEY ("profile_a_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "profile_blends" ADD CONSTRAINT "profile_blends_profile_b_id_profiles_id_fk" FOREIGN KEY ("profile_b_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "profile_blend_invites_inviter_expiry" ON "profile_blend_invites" USING btree ("inviter_profile_id","expires_at");--> statement-breakpoint
CREATE INDEX "profile_blends_profile_a_active" ON "profile_blends" USING btree ("profile_a_id","revoked_at");--> statement-breakpoint
CREATE INDEX "profile_blends_profile_b_active" ON "profile_blends" USING btree ("profile_b_id","revoked_at");