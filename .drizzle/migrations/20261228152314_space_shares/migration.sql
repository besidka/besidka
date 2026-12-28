CREATE TABLE `space_share_files` (
	`id` integer PRIMARY KEY AUTOINCREMENT,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`share_id` integer NOT NULL,
	`snapshot_id` text NOT NULL,
	`file_id` integer NOT NULL,
	CONSTRAINT `fk_space_share_files_share_id_space_shares_id_fk` FOREIGN KEY (`share_id`) REFERENCES `space_shares`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_space_share_files_file_id_files_id_fk` FOREIGN KEY (`file_id`) REFERENCES `files`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `space_share_messages` (
	`id` integer PRIMARY KEY AUTOINCREMENT,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`share_id` integer NOT NULL,
	`snapshot_id` text NOT NULL,
	`position` integer NOT NULL,
	`message_id` text NOT NULL,
	`role` text NOT NULL,
	`parts` text NOT NULL,
	`reasoning` text NOT NULL,
	CONSTRAINT `fk_space_share_messages_share_id_space_shares_id_fk` FOREIGN KEY (`share_id`) REFERENCES `space_shares`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `space_share_people` (
	`id` integer PRIMARY KEY AUTOINCREMENT,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`share_id` integer NOT NULL,
	`organization_id` integer NOT NULL,
	`user_id` integer NOT NULL,
	CONSTRAINT `fk_space_share_people_share_id_space_shares_id_fk` FOREIGN KEY (`share_id`) REFERENCES `space_shares`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `space_shares` (
	`id` integer PRIMARY KEY,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`slug` text NOT NULL,
	`organization_id` integer NOT NULL,
	`user_id` integer NOT NULL,
	`kind` text NOT NULL,
	`chat_id` integer,
	`audience` text NOT NULL,
	`project_id` integer,
	`title` text DEFAULT '' NOT NULL,
	`show_files` integer DEFAULT false NOT NULL,
	`snapshot_id` text,
	`shared_at` integer,
	`google_opt_in_at` integer,
	CONSTRAINT `fk_space_shares_chat_id_chats_id_fk` FOREIGN KEY (`chat_id`) REFERENCES `chats`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_space_shares_project_id_projects_id_fk` FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE UNIQUE INDEX `uq_space_share_files_file` ON `space_share_files` (`share_id`,`snapshot_id`,`file_id`);--> statement-breakpoint
CREATE INDEX `idx_space_share_files_file` ON `space_share_files` (`file_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `uq_space_share_messages_position` ON `space_share_messages` (`share_id`,`snapshot_id`,`position`);--> statement-breakpoint
CREATE UNIQUE INDEX `uq_space_share_people_share_user` ON `space_share_people` (`share_id`,`user_id`);--> statement-breakpoint
CREATE INDEX `idx_space_share_people_user` ON `space_share_people` (`user_id`,`organization_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `uq_space_shares_slug` ON `space_shares` (`slug`);--> statement-breakpoint
CREATE UNIQUE INDEX `uq_space_shares_chat` ON `space_shares` (`chat_id`);--> statement-breakpoint
CREATE INDEX `idx_space_shares_organization` ON `space_shares` (`organization_id`,`shared_at`);--> statement-breakpoint
CREATE INDEX `idx_space_shares_user` ON `space_shares` (`user_id`,`organization_id`);--> statement-breakpoint
CREATE INDEX `idx_space_shares_project` ON `space_shares` (`project_id`) WHERE project_id IS NOT NULL;