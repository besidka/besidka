CREATE TABLE `sso_providers` (
	`id` integer PRIMARY KEY AUTOINCREMENT,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`provider_id` text NOT NULL,
	`organization_id` integer NOT NULL,
	`issuer` text NOT NULL,
	`client_id` text NOT NULL,
	`oidc_config` text NOT NULL,
	`domain` text NOT NULL,
	`domain_verified` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `uq_sso_providers_provider` ON `sso_providers` (`provider_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `uq_sso_providers_organization` ON `sso_providers` (`organization_id`);