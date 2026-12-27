CREATE TABLE `organization_invitation_emails` (
	`id` integer PRIMARY KEY AUTOINCREMENT,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`recipient_hash` text NOT NULL,
	`sender_id` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `idx_organization_invitation_emails_recipient` ON `organization_invitation_emails` (`recipient_hash`,`created_at`);--> statement-breakpoint
CREATE INDEX `idx_organization_invitation_emails_sender` ON `organization_invitation_emails` (`sender_id`,`created_at`);