CREATE TABLE `organization_connector_apps` (
	`id` integer PRIMARY KEY AUTOINCREMENT,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`organization_id` integer NOT NULL,
	`connector_id` integer NOT NULL,
	`client_id` text NOT NULL,
	`client_secret_encrypted` text NOT NULL,
	`issuer` text NOT NULL,
	`token_endpoint` text NOT NULL,
	`token_endpoint_auth_method` text NOT NULL,
	`scopes` text,
	`revision` text NOT NULL,
	`rejected_at` integer
);
--> statement-breakpoint
ALTER TABLE `connectors` ADD `organization_app_revision` text;--> statement-breakpoint
CREATE UNIQUE INDEX `uq_organization_connector_apps_connector` ON `organization_connector_apps` (`connector_id`);--> statement-breakpoint
CREATE INDEX `idx_organization_connector_apps_organization` ON `organization_connector_apps` (`organization_id`);