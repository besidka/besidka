CREATE TABLE `organization_connector_accounts` (
	`id` integer PRIMARY KEY AUTOINCREMENT,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`organization_id` integer NOT NULL,
	`connector_id` integer NOT NULL,
	`header_name` text NOT NULL,
	`header_value_encrypted` text NOT NULL,
	`consent_version` text NOT NULL,
	`consented_at` integer NOT NULL,
	`rejected_at` integer
);
--> statement-breakpoint
CREATE TABLE `organization_connector_opt_outs` (
	`id` integer PRIMARY KEY AUTOINCREMENT,
	`created_at` integer NOT NULL,
	`organization_id` integer NOT NULL,
	`connector_id` integer NOT NULL,
	`user_id` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `uq_organization_connector_accounts_connector` ON `organization_connector_accounts` (`connector_id`);--> statement-breakpoint
CREATE INDEX `idx_organization_connector_accounts_organization` ON `organization_connector_accounts` (`organization_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `uq_organization_connector_opt_outs_connector_user` ON `organization_connector_opt_outs` (`connector_id`,`user_id`);--> statement-breakpoint
CREATE INDEX `idx_organization_connector_opt_outs_organization_user` ON `organization_connector_opt_outs` (`organization_id`,`user_id`);--> statement-breakpoint
CREATE INDEX `idx_organization_connector_opt_outs_user` ON `organization_connector_opt_outs` (`user_id`);