CREATE TABLE `project_memory_entries` (
	`id` integer PRIMARY KEY,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`project_id` integer NOT NULL,
	`organization_id` integer NOT NULL,
	`title` text NOT NULL,
	`body` text NOT NULL,
	`added_by` integer NOT NULL,
	`updated_by` integer NOT NULL
);
--> statement-breakpoint
ALTER TABLE `project_states` ADD `memory_status` text DEFAULT 'idle' NOT NULL;--> statement-breakpoint
ALTER TABLE `project_states` ADD `memory_updated_at` integer;--> statement-breakpoint
ALTER TABLE `project_states` ADD `memory_dirty_at` integer;--> statement-breakpoint
ALTER TABLE `project_states` ADD `memory_provider` text;--> statement-breakpoint
ALTER TABLE `project_states` ADD `memory_model` text;--> statement-breakpoint
ALTER TABLE `project_states` ADD `memory_error` text;--> statement-breakpoint
ALTER TABLE `project_states` ADD `use_account_memory` integer;--> statement-breakpoint
ALTER TABLE `project_states` ADD `memory_auto_update` text;--> statement-breakpoint
ALTER TABLE `project_states` ADD `memory_auto_update_enabled_at` integer;--> statement-breakpoint
ALTER TABLE `memory_entries` ADD `organization_id` integer;--> statement-breakpoint
ALTER TABLE `memory_backfill_jobs` ADD `organization_id` integer;--> statement-breakpoint
DROP INDEX `uq_memory_entries_account_slug`;--> statement-breakpoint
CREATE INDEX `idx_project_memory_entries_project` ON `project_memory_entries` (`project_id`);--> statement-breakpoint
CREATE INDEX `idx_project_memory_entries_organization` ON `project_memory_entries` (`organization_id`);--> statement-breakpoint
CREATE INDEX `idx_project_states_auto_update_on` ON `project_states` (`user_id`) WHERE memory_auto_update = 'on';--> statement-breakpoint
CREATE UNIQUE INDEX `uq_memory_entries_organization_slug` ON `memory_entries` (`user_id`,`organization_id`,`category`,`slug`) WHERE project_id is null and organization_id is not null;--> statement-breakpoint
CREATE INDEX `idx_memory_entries_organization` ON `memory_entries` (`organization_id`,`user_id`) WHERE organization_id is not null;--> statement-breakpoint
CREATE UNIQUE INDEX `uq_memory_entries_account_slug` ON `memory_entries` (`user_id`,`category`,`slug`) WHERE project_id is null and organization_id is null;