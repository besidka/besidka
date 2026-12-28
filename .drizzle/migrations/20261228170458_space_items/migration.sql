CREATE TABLE `project_items` (
	`id` integer PRIMARY KEY AUTOINCREMENT,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`organization_id` integer NOT NULL,
	`project_id` integer NOT NULL,
	`kind` text NOT NULL,
	`format` text NOT NULL,
	`title` text NOT NULL,
	`revision` integer DEFAULT 1 NOT NULL,
	`file_id` integer NOT NULL,
	`spec_file_id` integer,
	`ai_generated` integer DEFAULT false NOT NULL,
	`source_key` text NOT NULL,
	`source_artifact_id` integer,
	`takedown_at` integer,
	`added_by` integer,
	`changed_by` integer,
	CONSTRAINT `fk_project_items_project_id_projects_id_fk` FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
ALTER TABLE `space_shares` ADD `artifact_id` integer;--> statement-breakpoint
ALTER TABLE `space_shares` ADD `version` integer;--> statement-breakpoint
ALTER TABLE `space_shares` ADD `document_root_id` integer;--> statement-breakpoint
ALTER TABLE `space_shares` ADD `document_id` integer REFERENCES documents(id) ON DELETE CASCADE;--> statement-breakpoint
CREATE INDEX `idx_project_items_project` ON `project_items` (`project_id`,`updated_at`);--> statement-breakpoint
CREATE INDEX `idx_project_items_file` ON `project_items` (`file_id`);--> statement-breakpoint
CREATE INDEX `idx_project_items_spec_file` ON `project_items` (`spec_file_id`);--> statement-breakpoint
CREATE INDEX `idx_project_items_source` ON `project_items` (`organization_id`,`source_key`);--> statement-breakpoint
CREATE INDEX `idx_project_items_source_artifact` ON `project_items` (`source_artifact_id`);--> statement-breakpoint
CREATE INDEX `idx_project_items_added_by` ON `project_items` (`added_by`);--> statement-breakpoint
CREATE INDEX `idx_project_items_changed_by` ON `project_items` (`changed_by`);--> statement-breakpoint
CREATE UNIQUE INDEX `uq_space_shares_artifact` ON `space_shares` (`artifact_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `uq_space_shares_document` ON `space_shares` (`document_root_id`);