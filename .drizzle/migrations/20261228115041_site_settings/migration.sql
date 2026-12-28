CREATE TABLE `site_settings` (
	`key` text PRIMARY KEY,
	`value` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
