CREATE TABLE `bit_drive_connections` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`business_id` integer NOT NULL,
	`provider` text DEFAULT 'google' NOT NULL,
	`client_id` text NOT NULL,
	`client_secret` text NOT NULL,
	`refresh_token` text NOT NULL,
	`account_email` text,
	`folder_id` text,
	`folder_name` text DEFAULT 'HitBit manifest backups' NOT NULL,
	`last_error` text,
	`connected_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `bit_drive_connections_business_unique` ON `bit_drive_connections` (`business_id`);
--> statement-breakpoint
ALTER TABLE `bit_manifest_files` ADD COLUMN `drive_file_id` text;
--> statement-breakpoint
ALTER TABLE `bit_manifest_files` ADD COLUMN `drive_url` text;
--> statement-breakpoint
ALTER TABLE `bit_manifest_files` ADD COLUMN `drive_backed_up_at` integer;
--> statement-breakpoint
ALTER TABLE `bit_manifest_files` ADD COLUMN `drive_error` text;
