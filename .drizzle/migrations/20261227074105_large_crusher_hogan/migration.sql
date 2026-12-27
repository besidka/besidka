CREATE TABLE `organization_policy_events` (
	`id` integer PRIMARY KEY AUTOINCREMENT,
	`created_at` integer NOT NULL,
	`organization_id` integer NOT NULL,
	`actor_user_id` integer,
	`action` text NOT NULL,
	`feature` text,
	`models` integer
);
--> statement-breakpoint
ALTER TABLE `organizations` ADD `feature_rules` text;--> statement-breakpoint
ALTER TABLE `organizations` ADD `allowed_models` text;--> statement-breakpoint
CREATE INDEX `idx_organization_policy_events_organization` ON `organization_policy_events` (`organization_id`,`id`);--> statement-breakpoint
CREATE INDEX `idx_organization_policy_events_actor` ON `organization_policy_events` (`actor_user_id`);