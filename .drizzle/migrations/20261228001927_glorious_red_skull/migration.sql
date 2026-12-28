CREATE TABLE `project_members` (
	`id` integer PRIMARY KEY AUTOINCREMENT,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`project_id` integer NOT NULL,
	`organization_id` integer NOT NULL,
	`user_id` integer NOT NULL,
	`role` text NOT NULL,
	`added_by` integer
);
--> statement-breakpoint
CREATE TABLE `project_states` (
	`id` integer PRIMARY KEY AUTOINCREMENT,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`project_id` integer NOT NULL,
	`organization_id` integer NOT NULL,
	`user_id` integer NOT NULL,
	`pinned_at` integer,
	`activity_at` integer
);
--> statement-breakpoint
ALTER TABLE `projects` ADD `instructions_version` integer;--> statement-breakpoint
ALTER TABLE `projects` ADD `instructions_updated_at` integer;--> statement-breakpoint
ALTER TABLE `projects` ADD `instructions_updated_by` integer;--> statement-breakpoint
ALTER TABLE `projects` ADD `audience` text;--> statement-breakpoint
ALTER TABLE `projects` ADD `everyone_role` text;--> statement-breakpoint
CREATE UNIQUE INDEX `uq_project_members_project_user` ON `project_members` (`project_id`,`user_id`);--> statement-breakpoint
CREATE INDEX `idx_project_members_user` ON `project_members` (`user_id`,`organization_id`);--> statement-breakpoint
CREATE INDEX `idx_project_members_organization` ON `project_members` (`organization_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `uq_project_states_project_user` ON `project_states` (`project_id`,`user_id`);--> statement-breakpoint
CREATE INDEX `idx_project_states_user` ON `project_states` (`user_id`,`organization_id`);--> statement-breakpoint
CREATE INDEX `idx_project_states_organization` ON `project_states` (`organization_id`);--> statement-breakpoint
CREATE INDEX `idx_projects_audience` ON `projects` (`organization_id`,`audience`) WHERE audience IS NOT NULL;