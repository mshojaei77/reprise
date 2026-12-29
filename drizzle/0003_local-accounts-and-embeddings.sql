ALTER TYPE "public"."interaction_kind" ADD VALUE 'liked';--> statement-breakpoint
ALTER TYPE "public"."interaction_kind" ADD VALUE 'like_removed';--> statement-breakpoint
ALTER TYPE "public"."interaction_kind" ADD VALUE 'would_recommend';--> statement-breakpoint
ALTER TYPE "public"."interaction_kind" ADD VALUE 'recommendation_intent_removed';--> statement-breakpoint
ALTER TYPE "public"."interaction_kind" ADD VALUE 'watch_abandoned';--> statement-breakpoint
CREATE TABLE "local_accounts" (
	"username" text PRIMARY KEY NOT NULL,
	"profile_id" uuid NOT NULL,
	"password_hash" text NOT NULL,
	CONSTRAINT "local_accounts_profile_id_unique" UNIQUE("profile_id")
);
--> statement-breakpoint
CREATE TABLE "local_sessions" (
	"token_hash" text PRIMARY KEY NOT NULL,
	"profile_id" uuid NOT NULL,
	"expires_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "media_embeddings" (
	"media_id" uuid NOT NULL,
	"model_revision" text NOT NULL,
	"source_text" text NOT NULL,
	"embedding" vector(384) NOT NULL,
	CONSTRAINT "media_embeddings_media_id_model_revision_pk" PRIMARY KEY("media_id","model_revision")
);
--> statement-breakpoint
ALTER TABLE "local_accounts" ADD CONSTRAINT "local_accounts_profile_id_profiles_id_fk" FOREIGN KEY ("profile_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "local_sessions" ADD CONSTRAINT "local_sessions_profile_id_profiles_id_fk" FOREIGN KEY ("profile_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "media_embeddings" ADD CONSTRAINT "media_embeddings_media_id_media_id_fk" FOREIGN KEY ("media_id") REFERENCES "public"."media"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "local_sessions_profile_expiry" ON "local_sessions" USING btree ("profile_id","expires_at");--> statement-breakpoint
CREATE INDEX "media_embeddings_cosine" ON "media_embeddings" USING hnsw ("embedding" vector_cosine_ops);