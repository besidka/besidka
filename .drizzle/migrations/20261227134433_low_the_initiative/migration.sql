CREATE TABLE `skill_organization_copies` (
	`id` integer PRIMARY KEY AUTOINCREMENT,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`skill_id` integer NOT NULL,
	`user_id` integer,
	`organization_id` integer NOT NULL,
	`provider_skill_id` text NOT NULL,
	`provider_skill_version` text NOT NULL,
	`provider_uploaded_name` text NOT NULL,
	`released_at` integer
);
--> statement-breakpoint
CREATE UNIQUE INDEX `uq_skill_organization_copies_live` ON `skill_organization_copies` (`skill_id`,`organization_id`) WHERE "skill_organization_copies"."released_at" is null;--> statement-breakpoint
CREATE INDEX `idx_skill_organization_copies_organization` ON `skill_organization_copies` (`organization_id`,`user_id`);--> statement-breakpoint
CREATE INDEX `idx_skill_organization_copies_user` ON `skill_organization_copies` (`user_id`);--> statement-breakpoint
CREATE INDEX `idx_skill_organization_copies_released` ON `skill_organization_copies` (`released_at`,`updated_at`);