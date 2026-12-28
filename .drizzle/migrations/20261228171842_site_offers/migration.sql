CREATE TABLE `site_offer_items` (
	`id` integer PRIMARY KEY AUTOINCREMENT,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`offer_id` integer NOT NULL,
	`service` text NOT NULL,
	`model` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `site_offers` (
	`id` integer PRIMARY KEY AUTOINCREMENT,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`provider` text NOT NULL,
	`is_open` integer NOT NULL,
	`starts_on` text,
	`ends_on` text
);
--> statement-breakpoint
ALTER TABLE `organizations` ADD `allows_site_keys` integer;--> statement-breakpoint
ALTER TABLE `site_keys` ADD `version` text;--> statement-breakpoint
CREATE UNIQUE INDEX `uq_site_offer_items_offer_service_model` ON `site_offer_items` (`offer_id`,`service`,`model`);--> statement-breakpoint
CREATE INDEX `idx_site_offers_provider` ON `site_offers` (`provider`);