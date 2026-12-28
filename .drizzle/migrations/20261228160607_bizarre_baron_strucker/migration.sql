CREATE TABLE `organization_connector_gateways` (
	`id` integer PRIMARY KEY AUTOINCREMENT,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`organization_id` integer NOT NULL,
	`connector_id` integer NOT NULL,
	`origin` text NOT NULL,
	`header_names` text NOT NULL,
	`headers_encrypted` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `uq_organization_connector_gateways_connector` ON `organization_connector_gateways` (`connector_id`);--> statement-breakpoint
CREATE INDEX `idx_organization_connector_gateways_organization` ON `organization_connector_gateways` (`organization_id`);