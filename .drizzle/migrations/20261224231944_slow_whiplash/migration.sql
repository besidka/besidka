CREATE TABLE `voice_calls` (
	`id` integer PRIMARY KEY,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`user_id` integer NOT NULL,
	`chat_id` integer,
	`provider` text NOT NULL,
	`gateway` text,
	`model` text NOT NULL,
	`voice` text NOT NULL,
	`provider_session_id` text,
	`started_at` integer NOT NULL,
	`ended_at` integer,
	`active_seconds` real DEFAULT 0 NOT NULL,
	`standby_seconds` real DEFAULT 0 NOT NULL,
	`usage` text,
	`cost` real DEFAULT 0 NOT NULL,
	`end_reason` text
);
--> statement-breakpoint
ALTER TABLE `user_settings` ADD `voice_chat` text;--> statement-breakpoint
ALTER TABLE `messages` ADD `voice_call_id` integer;--> statement-breakpoint
CREATE UNIQUE INDEX `uq_voice_calls_open_user` ON `voice_calls` (`user_id`) WHERE ended_at IS NULL;--> statement-breakpoint
CREATE INDEX `idx_voice_calls_user_started` ON `voice_calls` (`user_id`,`started_at`);--> statement-breakpoint
CREATE INDEX `idx_voice_calls_chat` ON `voice_calls` (`chat_id`);