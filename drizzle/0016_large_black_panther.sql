CREATE TABLE "recommendation_snapshots" (
	"profile_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"model_revision" text NOT NULL,
	"profile_revision" text NOT NULL,
	"payload" jsonb NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "recommendation_snapshots_profile_id_kind_pk" PRIMARY KEY("profile_id","kind"),
	CONSTRAINT "recommendation_snapshots_kind" CHECK ("recommendation_snapshots"."kind" ~ '^[a-z0-9_-]{1,48}$')
);
--> statement-breakpoint
ALTER TABLE "recommendation_snapshots" ADD CONSTRAINT "recommendation_snapshots_profile_id_profiles_id_fk" FOREIGN KEY ("profile_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;