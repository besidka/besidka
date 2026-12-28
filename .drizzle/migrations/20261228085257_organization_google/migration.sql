CREATE TABLE `organization_google_clients` (
	`id` integer PRIMARY KEY AUTOINCREMENT,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`organization_id` integer NOT NULL,
	`client_id` text NOT NULL,
	`client_secret_encrypted` text NOT NULL,
	`revision` text NOT NULL,
	`is_drive_on` integer NOT NULL,
	`is_gmail_on` integer NOT NULL,
	`is_calendar_on` integer NOT NULL,
	`tool_rules` text NOT NULL,
	`rejected_at` integer
);
--> statement-breakpoint
ALTER TABLE `google_connections` ADD `organization_id` integer;--> statement-breakpoint
ALTER TABLE `google_connections` ADD `organization_client_revision` text;--> statement-breakpoint
CREATE UNIQUE INDEX `uq_organization_google_clients_organization` ON `organization_google_clients` (`organization_id`);--> statement-breakpoint
CREATE INDEX `idx_google_connections_organization` ON `google_connections` (`organization_id`);