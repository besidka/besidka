CREATE TABLE `site_usage_marks` (
	`id` integer PRIMARY KEY AUTOINCREMENT,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`offer_id` integer NOT NULL,
	`day` text NOT NULL,
	`kind` text NOT NULL,
	`mark` text NOT NULL,
	`cost` real NOT NULL
);
--> statement-breakpoint
ALTER TABLE `site_offers` ADD `network_daily_limit` real;--> statement-breakpoint
ALTER TABLE `site_offers` ADD `minimum_account_age_days` integer;--> statement-breakpoint
ALTER TABLE `site_usage_reservations` ADD `network_mark` text;--> statement-breakpoint
ALTER TABLE `site_usage_reservations` ADD `mailbox_mark` text;--> statement-breakpoint
CREATE UNIQUE INDEX `uq_site_usage_marks_offer_day_kind_mark` ON `site_usage_marks` (`offer_id`,`day`,`kind`,`mark`);--> statement-breakpoint
CREATE INDEX `idx_site_usage_marks_day` ON `site_usage_marks` (`day`);