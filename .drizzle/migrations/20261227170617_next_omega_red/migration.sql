CREATE TABLE `key_usage_daily` (
	`id` integer PRIMARY KEY AUTOINCREMENT,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`payer_type` text NOT NULL,
	`payer_id` integer NOT NULL,
	`user_id` integer NOT NULL,
	`day` text NOT NULL,
	`feature` text NOT NULL,
	`provider` text NOT NULL,
	`model` text NOT NULL,
	`requests` integer NOT NULL,
	`input_tokens` integer NOT NULL,
	`output_tokens` integer NOT NULL,
	`cost` real NOT NULL,
	`estimated_requests` integer NOT NULL,
	`unpriced_requests` integer NOT NULL
);
--> statement-breakpoint
ALTER TABLE `organization_members` ADD `has_own_monthly_limit` integer;--> statement-breakpoint
ALTER TABLE `organization_members` ADD `monthly_limit` real;--> statement-breakpoint
ALTER TABLE `organizations` ADD `member_monthly_limit` real;--> statement-breakpoint
ALTER TABLE `organization_policy_events` ADD `member_user_id` integer;--> statement-breakpoint
ALTER TABLE `organization_policy_events` ADD `amount` real;--> statement-breakpoint
CREATE INDEX `idx_organization_policy_events_member` ON `organization_policy_events` (`member_user_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `uq_key_usage_daily_payer_user_day` ON `key_usage_daily` (`payer_type`,`payer_id`,`user_id`,`day`,`feature`,`provider`,`model`);--> statement-breakpoint
CREATE INDEX `idx_key_usage_daily_payer_day` ON `key_usage_daily` (`payer_type`,`payer_id`,`day`);--> statement-breakpoint
CREATE INDEX `idx_key_usage_daily_user` ON `key_usage_daily` (`user_id`);--> statement-breakpoint
CREATE INDEX `idx_key_usage_daily_day` ON `key_usage_daily` (`day`);