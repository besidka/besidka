CREATE TABLE `organization_blocked_hosts` (
	`id` integer PRIMARY KEY AUTOINCREMENT,
	`created_at` integer NOT NULL,
	`organization_id` integer NOT NULL,
	`host` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `organization_connector_events` (
	`id` integer PRIMARY KEY AUTOINCREMENT,
	`created_at` integer NOT NULL,
	`organization_id` integer NOT NULL,
	`actor_user_id` integer,
	`action` text NOT NULL,
	`subject` text,
	`tool_name` text,
	`amount` integer,
	`member_user_id` integer
);
--> statement-breakpoint
CREATE TABLE `organization_connector_people` (
	`id` integer PRIMARY KEY AUTOINCREMENT,
	`created_at` integer NOT NULL,
	`organization_id` integer NOT NULL,
	`connector_id` integer NOT NULL,
	`user_id` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `organization_connector_tools` (
	`id` integer PRIMARY KEY AUTOINCREMENT,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`organization_id` integer NOT NULL,
	`connector_id` integer NOT NULL,
	`tool_name` text NOT NULL,
	`definition_hash` text NOT NULL,
	`rule` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `organization_connectors` (
	`id` integer PRIMARY KEY AUTOINCREMENT,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`organization_id` integer NOT NULL,
	`title` text NOT NULL,
	`host` text NOT NULL,
	`url_encrypted` text NOT NULL,
	`address_hash` text NOT NULL,
	`preset_id` text,
	`enabled` integer NOT NULL,
	`access` text NOT NULL,
	`unreviewed_seen_at` integer
);
--> statement-breakpoint
ALTER TABLE `organizations` ADD `connector_rule` text;--> statement-breakpoint
CREATE UNIQUE INDEX `uq_organization_blocked_hosts_organization_host` ON `organization_blocked_hosts` (`organization_id`,`host`);--> statement-breakpoint
CREATE INDEX `idx_organization_connector_events_organization` ON `organization_connector_events` (`organization_id`,`id`);--> statement-breakpoint
CREATE INDEX `idx_organization_connector_events_actor` ON `organization_connector_events` (`actor_user_id`);--> statement-breakpoint
CREATE INDEX `idx_organization_connector_events_member` ON `organization_connector_events` (`member_user_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `uq_organization_connector_people_connector_user` ON `organization_connector_people` (`connector_id`,`user_id`);--> statement-breakpoint
CREATE INDEX `idx_organization_connector_people_organization_user` ON `organization_connector_people` (`organization_id`,`user_id`);--> statement-breakpoint
CREATE INDEX `idx_organization_connector_people_user` ON `organization_connector_people` (`user_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `uq_organization_connector_tools_connector_name` ON `organization_connector_tools` (`connector_id`,`tool_name`);--> statement-breakpoint
CREATE INDEX `idx_organization_connector_tools_organization` ON `organization_connector_tools` (`organization_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `uq_organization_connectors_organization_address` ON `organization_connectors` (`organization_id`,`address_hash`);