ALTER TABLE "ai_matches" ADD COLUMN "sentiment" text;--> statement-breakpoint
ALTER TABLE "ai_matches" ADD COLUMN "sentiment_score" integer;--> statement-breakpoint
ALTER TABLE "ai_matches" ADD COLUMN "sentiment_summary" text;--> statement-breakpoint
ALTER TABLE "ai_matches" ADD COLUMN "sentiment_analyzed_at" text;