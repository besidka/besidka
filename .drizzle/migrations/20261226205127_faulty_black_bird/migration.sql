CREATE TABLE `organization_invitations` (
	`id` integer PRIMARY KEY AUTOINCREMENT,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`organization_id` integer NOT NULL,
	`email` text NOT NULL,
	`role` text NOT NULL,
	`status` text NOT NULL,
	`expires_at` integer NOT NULL,
	`inviter_id` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `organization_members` (
	`id` integer PRIMARY KEY AUTOINCREMENT,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`organization_id` integer NOT NULL,
	`user_id` integer NOT NULL,
	`role` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `organizations` (
	`id` integer PRIMARY KEY AUTOINCREMENT,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`name` text NOT NULL,
	`slug` text NOT NULL,
	`logo` text,
	`metadata` text,
	`seats` integer
);
--> statement-breakpoint
ALTER TABLE `sessions` ADD `active_organization_id` text;--> statement-breakpoint
CREATE INDEX `idx_organization_invitations_organization` ON `organization_invitations` (`organization_id`,`status`);--> statement-breakpoint
CREATE INDEX `idx_organization_invitations_email` ON `organization_invitations` (`email`);--> statement-breakpoint
CREATE INDEX `idx_organization_invitations_inviter` ON `organization_invitations` (`inviter_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `uq_organization_members_organization_user` ON `organization_members` (`organization_id`,`user_id`);--> statement-breakpoint
CREATE INDEX `idx_organization_members_user` ON `organization_members` (`user_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `uq_organizations_slug` ON `organizations` (`slug`);