CREATE TABLE "generated_collection_exclusions" (
	"collection_id" uuid NOT NULL,
	"media_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "generated_collection_exclusions_collection_id_media_id_pk" PRIMARY KEY("collection_id","media_id")
);
--> statement-breakpoint
ALTER TABLE "generated_collection_exclusions" ADD CONSTRAINT "generated_collection_exclusions_collection_id_collections_id_fk" FOREIGN KEY ("collection_id") REFERENCES "public"."collections"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "generated_collection_exclusions" ADD CONSTRAINT "generated_collection_exclusions_media_id_media_id_fk" FOREIGN KEY ("media_id") REFERENCES "public"."media"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "generated_collection_exclusions_media" ON "generated_collection_exclusions" USING btree ("media_id","collection_id");