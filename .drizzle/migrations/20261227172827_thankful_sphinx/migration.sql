CREATE TABLE `organization_domains` (
	`id` integer PRIMARY KEY AUTOINCREMENT,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`organization_id` integer NOT NULL,
	`domain` text NOT NULL,
	`token` text NOT NULL,
	`join_mode` text NOT NULL,
	`verified_at` integer,
	`proven_at` integer,
	`checked_at` integer
);
--> statement-breakpoint
CREATE TABLE `organization_join_requests` (
	`id` integer PRIMARY KEY AUTOINCREMENT,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`organization_id` integer NOT NULL,
	`user_id` integer NOT NULL,
	`status` text NOT NULL,
	`notified_at` integer
);
--> statement-breakpoint
CREATE UNIQUE INDEX `uq_organization_domains_organization_domain` ON `organization_domains` (`organization_id`,`domain`);--> statement-breakpoint
CREATE UNIQUE INDEX `uq_organization_domains_verified_domain` ON `organization_domains` (`domain`) WHERE verified_at IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX `uq_organization_join_requests_organization_user` ON `organization_join_requests` (`organization_id`,`user_id`);--> statement-breakpoint
CREATE INDEX `idx_organization_join_requests_user` ON `organization_join_requests` (`user_id`);