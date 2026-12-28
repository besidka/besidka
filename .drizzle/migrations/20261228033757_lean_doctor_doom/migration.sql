CREATE TABLE `organization_connector_requests` (
	`id` integer PRIMARY KEY AUTOINCREMENT,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`organization_id` integer NOT NULL,
	`user_id` integer NOT NULL,
	`title` text NOT NULL,
	`host` text NOT NULL,
	`url_encrypted` text NOT NULL,
	`address_hash` text NOT NULL,
	`preset_id` text,
	`is_from_directory` integer,
	`reason` text NOT NULL,
	`status` text NOT NULL,
	`answer_note` text,
	`answered_at` integer
);
--> statement-breakpoint
ALTER TABLE `organizations` ADD `connector_requests_off` integer;--> statement-breakpoint
ALTER TABLE `organizations` ADD `connector_requests_emailed_at` integer;--> statement-breakpoint
CREATE UNIQUE INDEX `uq_organization_connector_requests_person_address` ON `organization_connector_requests` (`organization_id`,`user_id`,`address_hash`);--> statement-breakpoint
CREATE INDEX `idx_organization_connector_requests_status` ON `organization_connector_requests` (`organization_id`,`status`);--> statement-breakpoint
CREATE INDEX `idx_organization_connector_requests_user` ON `organization_connector_requests` (`user_id`);--> statement-breakpoint
CREATE INDEX `idx_organization_connector_requests_answered` ON `organization_connector_requests` (`answered_at`);