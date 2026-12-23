CREATE TABLE "ai_bot_daily_stats" (
	"id" text PRIMARY KEY NOT NULL,
	"project_id" text NOT NULL,
	"day" text NOT NULL,
	"bot_name" text NOT NULL,
	"bot_category" text NOT NULL,
	"path" text NOT NULL,
	"status_class" text NOT NULL,
	"hits" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "ai_bot_keys" (
	"id" text PRIMARY KEY NOT NULL,
	"project_id" text NOT NULL,
	"label" text NOT NULL,
	"key_hash" text NOT NULL,
	"key_prefix" text NOT NULL,
	"created_at" text NOT NULL,
	"revoked_at" text
);
--> statement-breakpoint
CREATE TABLE "ai_bot_recent_events" (
	"id" text PRIMARY KEY NOT NULL,
	"project_id" text NOT NULL,
	"bot_name" text NOT NULL,
	"bot_category" text NOT NULL,
	"path" text NOT NULL,
	"status_code" integer NOT NULL,
	"referrer" text,
	"user_agent" text,
	"occurred_at" text NOT NULL
);
--> statement-breakpoint
ALTER TABLE "ai_bot_daily_stats" ADD CONSTRAINT "ai_bot_daily_stats_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_bot_keys" ADD CONSTRAINT "ai_bot_keys_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_bot_recent_events" ADD CONSTRAINT "ai_bot_recent_events_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "ai_bot_daily_stats_uniq_idx" ON "ai_bot_daily_stats" USING btree ("project_id","day","bot_name","path","status_class");--> statement-breakpoint
CREATE INDEX "ai_bot_daily_stats_project_day_idx" ON "ai_bot_daily_stats" USING btree ("project_id","day");--> statement-breakpoint
CREATE INDEX "ai_bot_keys_project_idx" ON "ai_bot_keys" USING btree ("project_id");--> statement-breakpoint
CREATE UNIQUE INDEX "ai_bot_keys_hash_idx" ON "ai_bot_keys" USING btree ("key_hash");--> statement-breakpoint
CREATE INDEX "ai_bot_recent_events_project_occurred_idx" ON "ai_bot_recent_events" USING btree ("project_id","occurred_at");