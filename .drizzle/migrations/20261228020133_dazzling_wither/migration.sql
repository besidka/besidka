ALTER TABLE `connector_tool_calls` ADD `organization_connector_id` integer;--> statement-breakpoint
ALTER TABLE `connectors` ADD `organization_id` integer;--> statement-breakpoint
ALTER TABLE `connectors` ADD `organization_connector_id` integer;--> statement-breakpoint
CREATE INDEX `idx_connector_tool_calls_organization` ON `connector_tool_calls` (`organization_connector_id`,`created_at`);--> statement-breakpoint
CREATE UNIQUE INDEX `uq_connectors_user_organization_connector` ON `connectors` (`user_id`,`organization_connector_id`);--> statement-breakpoint
CREATE INDEX `idx_connectors_organization` ON `connectors` (`organization_id`,`organization_connector_id`);