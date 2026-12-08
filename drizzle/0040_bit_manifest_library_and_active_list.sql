ALTER TABLE `bit_items` ADD COLUMN `on_list` integer DEFAULT 1 NOT NULL;
--> statement-breakpoint
ALTER TABLE `bit_items` ADD COLUMN `starred` integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
CREATE TABLE `bit_manifest_files` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`business_id` integer NOT NULL,
	`name` text NOT NULL,
	`kind` text DEFAULT 'file' NOT NULL,
	`item_count` integer DEFAULT 0 NOT NULL,
	`content_text` text,
	`blob_key` text,
	`mime_type` text,
	`scan_id` integer,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
UPDATE `bit_items` SET `on_list` = 0 WHERE `business_id` IN (SELECT `id` FROM `bit_business` WHERE `uses_requisition` = 1);
