CREATE TABLE `app_error_reports` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`source` text NOT NULL,
	`kind` text NOT NULL,
	`message` text NOT NULL,
	`detail` text,
	`action_name` text,
	`duration_ms` integer,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `app_error_reports_created_at_idx` ON `app_error_reports` (`created_at`);
