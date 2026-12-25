CREATE TABLE `push_notices` (
	`id` integer PRIMARY KEY AUTOINCREMENT,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`user_id` integer NOT NULL,
	`subscription_id` integer NOT NULL,
	`title` text NOT NULL,
	`url` text NOT NULL,
	CONSTRAINT `fk_push_notices_user_id_users_id_fk` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_push_notices_subscription_id_push_subscriptions_id_fk` FOREIGN KEY (`subscription_id`) REFERENCES `push_subscriptions`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE INDEX `idx_push_notices_subscription_id` ON `push_notices` (`subscription_id`);--> statement-breakpoint
CREATE INDEX `idx_push_notices_user_id` ON `push_notices` (`user_id`);