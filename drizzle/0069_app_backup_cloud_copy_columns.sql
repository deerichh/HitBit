ALTER TABLE `app_backups` ADD COLUMN `cloud_provider` text;
--> statement-breakpoint
ALTER TABLE `app_backups` ADD COLUMN `cloud_account` text;
--> statement-breakpoint
ALTER TABLE `app_backups` ADD COLUMN `cloud_file_id` text;
--> statement-breakpoint
ALTER TABLE `app_backups` ADD COLUMN `cloud_file_name` text;
--> statement-breakpoint
ALTER TABLE `app_backups` ADD COLUMN `cloud_url` text;
--> statement-breakpoint
ALTER TABLE `app_backups` ADD COLUMN `cloud_backed_up_at` integer;
--> statement-breakpoint
ALTER TABLE `app_backups` ADD COLUMN `cloud_error` text;
