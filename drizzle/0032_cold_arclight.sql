CREATE TABLE "collection_folders" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"profile_id" uuid NOT NULL,
	"name" text NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "collection_folders_profile_name" UNIQUE("profile_id","name"),
	CONSTRAINT "collection_folders_name_length" CHECK (length(trim("collection_folders"."name")) BETWEEN 1 AND 80),
	CONSTRAINT "collection_folders_position_nonnegative" CHECK ("collection_folders"."position" >= 0)
);
--> statement-breakpoint
ALTER TABLE "collections" ADD COLUMN "folder_id" uuid;--> statement-breakpoint
ALTER TABLE "collection_folders" ADD CONSTRAINT "collection_folders_profile_id_profiles_id_fk" FOREIGN KEY ("profile_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "collection_folders_profile_position" ON "collection_folders" USING btree ("profile_id","position");--> statement-breakpoint
ALTER TABLE "collections" ADD CONSTRAINT "collections_folder_id_collection_folders_id_fk" FOREIGN KEY ("folder_id") REFERENCES "public"."collection_folders"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "collections_profile_folder" ON "collections" USING btree ("profile_id","folder_id");