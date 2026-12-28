CREATE TABLE `organization_telemetry` (
	`id` integer PRIMARY KEY AUTOINCREMENT,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`organization_id` integer NOT NULL,
	`endpoint` text NOT NULL,
	`headers_encrypted` text NOT NULL,
	`failures` integer NOT NULL,
	`last_delivered_at` integer,
	`last_error` text,
	`last_error_at` integer,
	`next_attempt_at` integer NOT NULL,
	`lease_until` integer
);
--> statement-breakpoint
CREATE TABLE `organization_telemetry_events` (
	`id` integer PRIMARY KEY AUTOINCREMENT,
	`created_at` integer NOT NULL,
	`event_id` text NOT NULL,
	`organization_id` integer NOT NULL,
	`user_id` integer,
	`member_user_id` integer,
	`kind` text NOT NULL,
	`data` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `uq_organization_telemetry_organization` ON `organization_telemetry` (`organization_id`);--> statement-breakpoint
CREATE INDEX `idx_organization_telemetry_events_organization` ON `organization_telemetry_events` (`organization_id`,`id`);--> statement-breakpoint
CREATE INDEX `idx_organization_telemetry_events_created` ON `organization_telemetry_events` (`created_at`);--> statement-breakpoint
CREATE INDEX `idx_organization_telemetry_events_user` ON `organization_telemetry_events` (`user_id`);--> statement-breakpoint
CREATE INDEX `idx_organization_telemetry_events_member` ON `organization_telemetry_events` (`member_user_id`);