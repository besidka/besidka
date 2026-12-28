ALTER TABLE `organizations` ADD `storage_limit_bytes` integer;--> statement-breakpoint
ALTER TABLE `projects` ADD `files_given_at` integer;--> statement-breakpoint
ALTER TABLE `projects` ADD `knowledge_storage_user_id` integer;--> statement-breakpoint
ALTER TABLE `files` ADD `held_by_project_id` integer;--> statement-breakpoint
CREATE INDEX `idx_files_held_by_project` ON `files` (`held_by_project_id`) WHERE held_by_project_id IS NOT NULL;