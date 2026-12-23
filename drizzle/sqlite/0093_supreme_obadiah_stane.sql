CREATE TABLE `ai_recommendations` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`run_id` text,
	`category` text NOT NULL,
	`priority` text NOT NULL,
	`title` text NOT NULL,
	`description` text NOT NULL,
	`target_topic` text,
	`target_url` text,
	`evidence_json` text,
	`status` text DEFAULT 'open' NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`run_id`) REFERENCES `ai_runs`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `ai_recommendations_project_created_idx` ON `ai_recommendations` (`project_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `ai_recommendations_project_status_idx` ON `ai_recommendations` (`project_id`,`status`);--> statement-breakpoint
CREATE TABLE `ai_source_enrichment` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`domain` text NOT NULL,
	`url` text,
	`domain_rank` integer,
	`referring_domains` integer,
	`author_name` text,
	`contact_email` text,
	`contact_url` text,
	`social_links_json` text,
	`notes` text,
	`outreach_status` text DEFAULT 'none' NOT NULL,
	`enriched_at` text,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `ai_source_enrichment_project_domain_idx` ON `ai_source_enrichment` (`project_id`,`domain`);