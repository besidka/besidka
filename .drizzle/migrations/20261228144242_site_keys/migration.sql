CREATE TABLE `site_keys` (
	`id` integer PRIMARY KEY AUTOINCREMENT,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`provider` text NOT NULL,
	`api_key` text NOT NULL,
	`paid_tier_confirmed_at` integer
);
--> statement-breakpoint
CREATE UNIQUE INDEX `uq_site_keys_provider` ON `site_keys` (`provider`);