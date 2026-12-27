ALTER TABLE `organizations` ADD `site_feature_rules` text;--> statement-breakpoint
ALTER TABLE `organizations` ADD `suspended_at` integer;--> statement-breakpoint
ALTER TABLE `feature_audit_log` ADD `target_organization_id` integer;--> statement-breakpoint
CREATE INDEX `idx_feature_audit_organization` ON `feature_audit_log` (`target_organization_id`);