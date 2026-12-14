CREATE TABLE `feedback` (
	`id` integer PRIMARY KEY AUTOINCREMENT,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`user_id` integer,
	`submission_key` text,
	`channel` text NOT NULL,
	`client_id` text,
	`model` text,
	`rating` integer,
	`message` text,
	`name` text,
	`images` text,
	`images_deleted_at` integer,
	`context` text,
	`status` text NOT NULL,
	`closed_at` integer,
	`admin_note` text,
	`receipt_sent_at` integer,
	`owner_notified_at` integer
);
--> statement-breakpoint
CREATE TABLE `feedback_rating_history` (
	`id` integer PRIMARY KEY AUTOINCREMENT,
	`created_at` integer NOT NULL,
	`user_id` integer NOT NULL,
	`rating` integer NOT NULL,
	`previous_rating` integer,
	`change` text NOT NULL,
	`channel` text NOT NULL,
	`feedback_id` integer
);
--> statement-breakpoint
CREATE TABLE `feedback_ratings` (
	`user_id` integer PRIMARY KEY,
	`rating` integer NOT NULL,
	`channel` text NOT NULL,
	`feedback_id` integer,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `feedback_replies` (
	`id` integer PRIMARY KEY AUTOINCREMENT,
	`created_at` integer NOT NULL,
	`feedback_id` integer NOT NULL,
	`body` text NOT NULL,
	`email_status` text NOT NULL,
	`actor_user_id` integer
);
--> statement-breakpoint
CREATE INDEX `idx_feedback_user_created` ON `feedback` (`user_id`,`created_at`);--> statement-breakpoint
CREATE UNIQUE INDEX `uq_feedback_user_submission` ON `feedback` (`user_id`,`submission_key`);--> statement-breakpoint
CREATE INDEX `idx_feedback_status_created` ON `feedback` (`status`,`created_at`);--> statement-breakpoint
CREATE INDEX `idx_feedback_closed` ON `feedback` (`status`,`closed_at`);--> statement-breakpoint
CREATE INDEX `idx_feedback_rating_history_user` ON `feedback_rating_history` (`user_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `idx_feedback_rating_history_created` ON `feedback_rating_history` (`created_at`);--> statement-breakpoint
CREATE INDEX `idx_feedback_replies_feedback` ON `feedback_replies` (`feedback_id`);