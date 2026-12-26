CREATE TABLE `chat_background_runs` (
	`id` integer PRIMARY KEY,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`chat_id` integer NOT NULL,
	`user_id` integer NOT NULL,
	`source_run_id` text NOT NULL,
	`message_id` text,
	`origin` text NOT NULL,
	`status` text NOT NULL,
	`reason` text,
	`error` text,
	`round` integer NOT NULL,
	`rounds_run` integer NOT NULL,
	`current_run_id` text,
	`cost_limit_usd` real NOT NULL,
	`start_cost_usd` real,
	`app_origin` text,
	`time_zone` text,
	`workflow_instance_id` text,
	`step_token_hash` text,
	`ready_at` integer,
	`ended_at` integer,
	CONSTRAINT `fk_chat_background_runs_chat_id_chats_id_fk` FOREIGN KEY (`chat_id`) REFERENCES `chats`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
ALTER TABLE `user_settings` ADD `background_tasks` text;--> statement-breakpoint
CREATE UNIQUE INDEX `uq_chat_background_runs_source_run` ON `chat_background_runs` (`source_run_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `uq_chat_background_runs_chat_active` ON `chat_background_runs` (`chat_id`) WHERE status in ('handover', 'waiting', 'running');--> statement-breakpoint
CREATE INDEX `idx_chat_background_runs_status_created` ON `chat_background_runs` (`status`,`created_at`);--> statement-breakpoint
CREATE INDEX `idx_chat_background_runs_user` ON `chat_background_runs` (`user_id`);