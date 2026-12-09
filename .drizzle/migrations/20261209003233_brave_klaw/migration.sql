CREATE TABLE `auto_web_search_feedback` (
	`id` integer PRIMARY KEY AUTOINCREMENT,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`user_id` integer NOT NULL,
	`chat_id` text NOT NULL,
	`message_id` text NOT NULL,
	`verdict` text NOT NULL,
	`outcome` text NOT NULL,
	`searched` text NOT NULL,
	`score` real,
	`provider` text,
	`model` text,
	`search_provider` text
);
--> statement-breakpoint
CREATE UNIQUE INDEX `uq_auto_web_search_feedback_user_message` ON `auto_web_search_feedback` (`user_id`,`message_id`);--> statement-breakpoint
CREATE INDEX `idx_auto_web_search_feedback_chat` ON `auto_web_search_feedback` (`user_id`,`chat_id`);--> statement-breakpoint
CREATE INDEX `idx_auto_web_search_feedback_created` ON `auto_web_search_feedback` (`created_at`);