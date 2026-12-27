CREATE TABLE `organization_key_events` (
	`id` integer PRIMARY KEY AUTOINCREMENT,
	`created_at` integer NOT NULL,
	`organization_id` integer NOT NULL,
	`actor_user_id` integer,
	`action` text NOT NULL,
	`provider` text
);
--> statement-breakpoint
CREATE TABLE `organization_keys` (
	`id` integer PRIMARY KEY AUTOINCREMENT,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`organization_id` integer NOT NULL,
	`provider` text NOT NULL,
	`api_key` text NOT NULL,
	`paid_tier_confirmed_at` integer
);
--> statement-breakpoint
ALTER TABLE `organizations` ADD `allows_member_keys` integer;--> statement-breakpoint
CREATE INDEX `idx_organization_key_events_organization` ON `organization_key_events` (`organization_id`,`id`);--> statement-breakpoint
CREATE INDEX `idx_organization_key_events_actor` ON `organization_key_events` (`actor_user_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `uq_organization_keys_organization_provider` ON `organization_keys` (`organization_id`,`provider`);