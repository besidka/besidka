CREATE TABLE `site_offer_spending` (
	`id` integer PRIMARY KEY AUTOINCREMENT,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`offer_id` integer NOT NULL,
	`period` text NOT NULL,
	`cost` real NOT NULL,
	`alerted_at` integer
);
--> statement-breakpoint
CREATE TABLE `site_usage_reservations` (
	`id` integer PRIMARY KEY AUTOINCREMENT,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`offer_id` integer NOT NULL,
	`user_id` integer NOT NULL,
	`day` text NOT NULL,
	`feature` text NOT NULL,
	`provider` text NOT NULL,
	`model` text NOT NULL,
	`cost` real NOT NULL,
	`expires_at` integer NOT NULL
);
--> statement-breakpoint
ALTER TABLE `site_offers` ADD `person_daily_limit` real;--> statement-breakpoint
ALTER TABLE `site_offers` ADD `site_daily_limit` real;--> statement-breakpoint
ALTER TABLE `site_offers` ADD `total_limit` real;--> statement-breakpoint
CREATE UNIQUE INDEX `uq_site_offer_spending_offer_period` ON `site_offer_spending` (`offer_id`,`period`);--> statement-breakpoint
CREATE INDEX `idx_site_usage_reservations_offer` ON `site_usage_reservations` (`offer_id`);--> statement-breakpoint
CREATE INDEX `idx_site_usage_reservations_user` ON `site_usage_reservations` (`user_id`);--> statement-breakpoint
CREATE INDEX `idx_site_usage_reservations_expires` ON `site_usage_reservations` (`expires_at`);