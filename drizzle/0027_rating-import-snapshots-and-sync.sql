CREATE TABLE "rating_import_snapshot_items" (
	"snapshot_id" uuid NOT NULL,
	"canonical_title_id" uuid,
	"external_title_id" text NOT NULL,
	"imported_rating" real NOT NULL,
	"original_rating_date" date,
	"source_provenance" jsonb DEFAULT '{}'::jsonb NOT NULL,
	CONSTRAINT "rating_import_snapshot_items_snapshot_id_external_title_id_pk" PRIMARY KEY("snapshot_id","external_title_id"),
	CONSTRAINT "rating_import_snapshot_items_rating" CHECK ("rating_import_snapshot_items"."imported_rating" BETWEEN 1 AND 10),
	CONSTRAINT "rating_import_snapshot_items_external_id" CHECK (length(trim("rating_import_snapshot_items"."external_title_id")) BETWEEN 1 AND 160)
);
--> statement-breakpoint
CREATE TABLE "rating_import_snapshots" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"profile_id" uuid NOT NULL,
	"provider" text NOT NULL,
	"source_account" text DEFAULT 'default' NOT NULL,
	"operation_id" uuid NOT NULL,
	"import_mode" text NOT NULL,
	"file_checksum" text NOT NULL,
	"source_export_date" date,
	"validation_status" text NOT NULL,
	"reconciliation_status" text NOT NULL,
	"summary" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"applied_at" timestamp with time zone,
	CONSTRAINT "rating_import_snapshots_operation_key" UNIQUE("profile_id","provider","source_account","operation_id"),
	CONSTRAINT "rating_import_snapshots_provider" CHECK (length(trim("rating_import_snapshots"."provider")) BETWEEN 1 AND 80),
	CONSTRAINT "rating_import_snapshots_account" CHECK (length(trim("rating_import_snapshots"."source_account")) BETWEEN 1 AND 160),
	CONSTRAINT "rating_import_snapshots_mode" CHECK ("rating_import_snapshots"."import_mode" IN ('complete', 'partial')),
	CONSTRAINT "rating_import_snapshots_checksum" CHECK (length("rating_import_snapshots"."file_checksum") = 64),
	CONSTRAINT "rating_import_snapshots_validation" CHECK ("rating_import_snapshots"."validation_status" IN ('validated', 'failed')),
	CONSTRAINT "rating_import_snapshots_status" CHECK ("rating_import_snapshots"."reconciliation_status" IN ('previewed', 'applied', 'failed', 'cancelled'))
);
--> statement-breakpoint
CREATE TABLE "rating_import_source_state" (
	"profile_id" uuid NOT NULL,
	"provider" text NOT NULL,
	"source_account" text DEFAULT 'default' NOT NULL,
	"canonical_title_id" uuid NOT NULL,
	"external_title_id" text NOT NULL,
	"personal_rating" real NOT NULL,
	"rated_at" date,
	"source_snapshot_id" uuid NOT NULL,
	"source_hash" text NOT NULL,
	"source_provenance" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "rating_import_source_state_profile_id_provider_source_account_canonical_title_id_pk" PRIMARY KEY("profile_id","provider","source_account","canonical_title_id"),
	CONSTRAINT "rating_import_source_state_external_key" UNIQUE("profile_id","provider","source_account","external_title_id"),
	CONSTRAINT "rating_import_source_state_provider" CHECK (length(trim("rating_import_source_state"."provider")) BETWEEN 1 AND 80),
	CONSTRAINT "rating_import_source_state_account" CHECK (length(trim("rating_import_source_state"."source_account")) BETWEEN 1 AND 160),
	CONSTRAINT "rating_import_source_state_external_id" CHECK (length(trim("rating_import_source_state"."external_title_id")) BETWEEN 1 AND 160),
	CONSTRAINT "rating_import_source_state_rating" CHECK ("rating_import_source_state"."personal_rating" BETWEEN 1 AND 10),
	CONSTRAINT "rating_import_source_state_hash" CHECK (length("rating_import_source_state"."source_hash") = 64)
);
--> statement-breakpoint
CREATE TABLE "rating_sync_acknowledgements" (
	"profile_id" uuid NOT NULL,
	"media_id" uuid NOT NULL,
	"destination_source" text NOT NULL,
	"desired_rating" real,
	"acknowledged_rating_revision" integer NOT NULL,
	"acknowledged_at" timestamp with time zone DEFAULT now() NOT NULL,
	"verification_status" text DEFAULT 'awaiting_verification' NOT NULL,
	"verified_snapshot_id" uuid,
	CONSTRAINT "rating_sync_acknowledgements_profile_id_media_id_destination_source_pk" PRIMARY KEY("profile_id","media_id","destination_source"),
	CONSTRAINT "rating_sync_acknowledgements_source" CHECK (length(trim("rating_sync_acknowledgements"."destination_source")) BETWEEN 1 AND 80),
	CONSTRAINT "rating_sync_acknowledgements_rating" CHECK ("rating_sync_acknowledgements"."desired_rating" IS NULL OR "rating_sync_acknowledgements"."desired_rating" BETWEEN 1 AND 10),
	CONSTRAINT "rating_sync_acknowledgements_revision" CHECK ("rating_sync_acknowledgements"."acknowledged_rating_revision" >= 0),
	CONSTRAINT "rating_sync_acknowledgements_status" CHECK ("rating_sync_acknowledgements"."verification_status" IN ('awaiting_verification', 'verified', 'discrepancy'))
);
--> statement-breakpoint
ALTER TABLE "interaction_state" ADD COLUMN "rating_revision" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "personal_rating_imports" ADD COLUMN "source_snapshot_id" uuid;--> statement-breakpoint
ALTER TABLE "rating_import_snapshot_items" ADD CONSTRAINT "rating_import_snapshot_items_snapshot_id_rating_import_snapshots_id_fk" FOREIGN KEY ("snapshot_id") REFERENCES "public"."rating_import_snapshots"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rating_import_snapshot_items" ADD CONSTRAINT "rating_import_snapshot_items_canonical_title_id_media_id_fk" FOREIGN KEY ("canonical_title_id") REFERENCES "public"."media"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rating_import_snapshots" ADD CONSTRAINT "rating_import_snapshots_profile_id_profiles_id_fk" FOREIGN KEY ("profile_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rating_import_source_state" ADD CONSTRAINT "rating_import_source_state_profile_id_profiles_id_fk" FOREIGN KEY ("profile_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rating_import_source_state" ADD CONSTRAINT "rating_import_source_state_canonical_title_id_media_id_fk" FOREIGN KEY ("canonical_title_id") REFERENCES "public"."media"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rating_import_source_state" ADD CONSTRAINT "rating_import_source_state_source_snapshot_id_rating_import_snapshots_id_fk" FOREIGN KEY ("source_snapshot_id") REFERENCES "public"."rating_import_snapshots"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rating_sync_acknowledgements" ADD CONSTRAINT "rating_sync_acknowledgements_profile_id_profiles_id_fk" FOREIGN KEY ("profile_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rating_sync_acknowledgements" ADD CONSTRAINT "rating_sync_acknowledgements_media_id_media_id_fk" FOREIGN KEY ("media_id") REFERENCES "public"."media"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rating_sync_acknowledgements" ADD CONSTRAINT "rating_sync_acknowledgements_verified_snapshot_id_rating_import_snapshots_id_fk" FOREIGN KEY ("verified_snapshot_id") REFERENCES "public"."rating_import_snapshots"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "rating_import_snapshot_items_canonical_title" ON "rating_import_snapshot_items" USING btree ("canonical_title_id","snapshot_id");--> statement-breakpoint
CREATE INDEX "rating_import_snapshots_profile_source_time" ON "rating_import_snapshots" USING btree ("profile_id","provider","source_account","created_at");--> statement-breakpoint
CREATE INDEX "rating_import_source_state_profile_source" ON "rating_import_source_state" USING btree ("profile_id","provider","source_account");--> statement-breakpoint
CREATE INDEX "rating_sync_acknowledgements_profile_source_status" ON "rating_sync_acknowledgements" USING btree ("profile_id","destination_source","verification_status");--> statement-breakpoint
ALTER TABLE "personal_rating_imports" ADD CONSTRAINT "personal_rating_imports_source_snapshot_id_rating_import_snapshots_id_fk" FOREIGN KEY ("source_snapshot_id") REFERENCES "public"."rating_import_snapshots"("id") ON DELETE set null ON UPDATE no action;