ALTER TABLE `projects` ADD `organization_id` integer;--> statement-breakpoint
ALTER TABLE `chats` ADD `organization_id` integer;--> statement-breakpoint
ALTER TABLE `files` ADD `organization_id` integer;--> statement-breakpoint
ALTER TABLE `research_jobs` ADD `organization_id` integer;--> statement-breakpoint
ALTER TABLE `artifacts` ADD `organization_id` integer;--> statement-breakpoint
ALTER TABLE `documents` ADD `organization_id` integer;--> statement-breakpoint
ALTER TABLE `voice_calls` ADD `organization_id` integer;--> statement-breakpoint
CREATE INDEX `idx_projects_organization` ON `projects` (`organization_id`,`user_id`) WHERE organization_id IS NOT NULL;--> statement-breakpoint
CREATE INDEX `idx_chats_organization` ON `chats` (`organization_id`,`user_id`) WHERE organization_id IS NOT NULL;--> statement-breakpoint
CREATE INDEX `idx_files_organization` ON `files` (`organization_id`,`user_id`) WHERE organization_id IS NOT NULL;--> statement-breakpoint
CREATE INDEX `idx_artifacts_organization` ON `artifacts` (`organization_id`,`user_id`) WHERE organization_id IS NOT NULL;--> statement-breakpoint
CREATE INDEX `idx_documents_organization` ON `documents` (`organization_id`,`user_id`) WHERE organization_id IS NOT NULL;--> statement-breakpoint
CREATE INDEX `idx_voice_calls_organization` ON `voice_calls` (`organization_id`,`user_id`) WHERE organization_id IS NOT NULL;