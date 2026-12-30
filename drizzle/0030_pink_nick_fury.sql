CREATE TABLE "personal_top_ten" (
	"profile_id" uuid NOT NULL,
	"media_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "personal_top_ten_profile_id_media_id_pk" PRIMARY KEY("profile_id","media_id"),
	CONSTRAINT "personal_top_ten_profile_position" UNIQUE("profile_id","position"),
	CONSTRAINT "personal_top_ten_position_range" CHECK ("personal_top_ten"."position" BETWEEN 1 AND 10)
);
--> statement-breakpoint
ALTER TABLE "personal_top_ten" ADD CONSTRAINT "personal_top_ten_profile_id_profiles_id_fk" FOREIGN KEY ("profile_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "personal_top_ten" ADD CONSTRAINT "personal_top_ten_media_id_media_id_fk" FOREIGN KEY ("media_id") REFERENCES "public"."media"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "personal_top_ten_profile_position_idx" ON "personal_top_ten" USING btree ("profile_id","position");