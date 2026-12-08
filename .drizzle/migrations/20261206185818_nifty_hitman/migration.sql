ALTER TABLE `documents` ADD `root_document_id` integer;--> statement-breakpoint
ALTER TABLE `documents` ADD `revision` integer;--> statement-breakpoint
CREATE INDEX `idx_documents_user_root` ON `documents` (`user_id`,`root_document_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `uq_documents_root_revision` ON `documents` (`root_document_id`,`revision`);