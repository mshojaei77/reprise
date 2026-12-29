ALTER TYPE "public"."interaction_kind" ADD VALUE 'watch_date_unknown';--> statement-breakpoint
CREATE TABLE "personal_history_imports" (
	"profile_id" uuid NOT NULL,
	"provider" text NOT NULL,
	"decision" text NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "personal_history_imports_profile_id_provider_pk" PRIMARY KEY("profile_id","provider"),
	CONSTRAINT "personal_history_imports_provider_not_empty" CHECK (length(trim("personal_history_imports"."provider")) > 0),
	CONSTRAINT "personal_history_imports_decision" CHECK ("personal_history_imports"."decision" IN ('reviewing', 'confirmed_unknown_dates', 'ratings_only'))
);
--> statement-breakpoint
ALTER TABLE "interaction_state" ADD COLUMN "unknown_date_watch_count" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "personal_history_imports" ADD CONSTRAINT "personal_history_imports_profile_id_profiles_id_fk" FOREIGN KEY ("profile_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;