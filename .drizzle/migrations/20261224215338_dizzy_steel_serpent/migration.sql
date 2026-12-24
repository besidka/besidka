CREATE TABLE `research_steps` (
	`job_id` integer NOT NULL,
	`name` text NOT NULL,
	`status` text NOT NULL,
	`usage` text,
	`sources` integer,
	`trace` text,
	`finished_at` integer,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	CONSTRAINT `research_steps_pk` PRIMARY KEY(`job_id`, `name`),
	CONSTRAINT `fk_research_steps_job_id_research_jobs_id_fk` FOREIGN KEY (`job_id`) REFERENCES `research_jobs`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
ALTER TABLE `user_settings` ADD `research` text;--> statement-breakpoint
ALTER TABLE `research_jobs` ADD `engine` text;--> statement-breakpoint
ALTER TABLE `research_jobs` ADD `gateway_id` text;--> statement-breakpoint
ALTER TABLE `research_jobs` ADD `search_provider` text;--> statement-breakpoint
ALTER TABLE `research_jobs` ADD `budget` text;--> statement-breakpoint
ALTER TABLE `research_jobs` ADD `cost_cap_usd` real;--> statement-breakpoint
ALTER TABLE `research_jobs` ADD `progress` text;--> statement-breakpoint
ALTER TABLE `research_jobs` ADD `workflow_instance_id` text;--> statement-breakpoint
ALTER TABLE `research_jobs` ADD `step_token_hash` text;--> statement-breakpoint
ALTER TABLE `research_jobs` ADD `stop_requested_at` integer;