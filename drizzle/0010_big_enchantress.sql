CREATE TABLE "personal_history_confirmation_batch_items" (
	"batch_id" uuid NOT NULL,
	"profile_id" uuid NOT NULL,
	"provider" text NOT NULL,
	"external_id" text NOT NULL,
	"media_id" uuid NOT NULL,
	"event_id" uuid NOT NULL,
	CONSTRAINT "personal_history_confirmation_batch_items_batch_id_external_id_pk" PRIMARY KEY("batch_id","external_id")
);
--> statement-breakpoint
CREATE TABLE "personal_history_confirmation_batches" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"profile_id" uuid NOT NULL,
	"provider" text NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"reverted_at" timestamp with time zone,
	CONSTRAINT "personal_history_confirmation_batches_identity_key" UNIQUE("id","profile_id","provider"),
	CONSTRAINT "personal_history_confirmation_batches_provider_not_empty" CHECK (length(trim("personal_history_confirmation_batches"."provider")) > 0),
	CONSTRAINT "personal_history_confirmation_batches_status" CHECK ("personal_history_confirmation_batches"."status" IN ('active', 'reverted')),
	CONSTRAINT "personal_history_confirmation_batches_reverted_at" CHECK (
    ("personal_history_confirmation_batches"."status" = 'reverted') = ("personal_history_confirmation_batches"."reverted_at" IS NOT NULL)
  )
);
--> statement-breakpoint
CREATE TABLE "personal_history_import_decisions" (
	"profile_id" uuid NOT NULL,
	"provider" text NOT NULL,
	"external_id" text NOT NULL,
	"media_id" uuid,
	"decision" text DEFAULT 'reviewing' NOT NULL,
	"batch_id" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "personal_history_import_decisions_profile_id_provider_external_id_pk" PRIMARY KEY("profile_id","provider","external_id"),
	CONSTRAINT "personal_history_import_decisions_provider_not_empty" CHECK (length(trim("personal_history_import_decisions"."provider")) > 0),
	CONSTRAINT "personal_history_import_decisions_external_id_not_empty" CHECK (length(trim("personal_history_import_decisions"."external_id")) > 0),
	CONSTRAINT "personal_history_import_decisions_decision" CHECK ("personal_history_import_decisions"."decision" IN ('reviewing', 'confirmed_unknown_dates', 'excluded')),
	CONSTRAINT "personal_history_import_decisions_batch" CHECK (
    ("personal_history_import_decisions"."decision" = 'confirmed_unknown_dates') = ("personal_history_import_decisions"."batch_id" IS NOT NULL)
  )
);
--> statement-breakpoint
ALTER TABLE "personal_history_confirmation_batch_items" ADD CONSTRAINT "history_batch_items_batch_fk" FOREIGN KEY ("batch_id","profile_id","provider") REFERENCES "public"."personal_history_confirmation_batches"("id","profile_id","provider") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "personal_history_confirmation_batch_items" ADD CONSTRAINT "history_batch_items_import_fk" FOREIGN KEY ("profile_id","provider","external_id") REFERENCES "public"."personal_rating_imports"("profile_id","provider","external_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "personal_history_confirmation_batch_items" ADD CONSTRAINT "history_batch_items_event_fk" FOREIGN KEY ("profile_id","media_id","event_id") REFERENCES "public"."interaction_events"("profile_id","media_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "personal_history_confirmation_batches" ADD CONSTRAINT "personal_history_confirmation_batches_profile_id_profiles_id_fk" FOREIGN KEY ("profile_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "personal_history_import_decisions" ADD CONSTRAINT "personal_history_import_decisions_media_id_media_id_fk" FOREIGN KEY ("media_id") REFERENCES "public"."media"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "personal_history_import_decisions" ADD CONSTRAINT "history_decisions_import_fk" FOREIGN KEY ("profile_id","provider","external_id") REFERENCES "public"."personal_rating_imports"("profile_id","provider","external_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "personal_history_import_decisions" ADD CONSTRAINT "history_decisions_batch_fk" FOREIGN KEY ("batch_id","profile_id","provider") REFERENCES "public"."personal_history_confirmation_batches"("id","profile_id","provider") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "personal_history_confirmation_batch_items_event" ON "personal_history_confirmation_batch_items" USING btree ("profile_id","event_id");--> statement-breakpoint
CREATE INDEX "personal_history_confirmation_batches_profile" ON "personal_history_confirmation_batches" USING btree ("profile_id","created_at");--> statement-breakpoint
CREATE INDEX "personal_history_import_decisions_review" ON "personal_history_import_decisions" USING btree ("profile_id","provider","decision");
